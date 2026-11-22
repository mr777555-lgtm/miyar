import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { adjustReserved } from "@/lib/stock";
import { round2 } from "@/lib/utils";
import { issueInvoice } from "@/lib/zatca";

type Params = { params: Promise<{ id: string }> };

/** POST /api/sales-orders/[id]/invoice — إصدار فاتورة ZATCA من أمر البيع */
export async function POST(request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "invoices.create" });
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const paymentMethod = body.paymentMethod ?? "CASH";
    // اختياري: كمية كل سطر المراد فوترتها (للفوترة الجزئية)
    const rawQuantities = body.quantities;
    const requestedQuantities: Record<string, number> =
      rawQuantities && typeof rawQuantities === "object" && !Array.isArray(rawQuantities) ? rawQuantities : {};

    const order = await prisma.salesOrder.findFirst({
      where: { id, tenantId: user.tenantId },
      include: { customer: true, lines: { orderBy: { lineNumber: "asc" } } },
    });
    if (!order) return NextResponse.json({ error: "أمر البيع غير موجود" }, { status: 404 });
    if (!["CONFIRMED", "PARTIALLY_INVOICED"].includes(order.status)) {
      return NextResponse.json({ error: "يجب تأكيد أمر البيع قبل إصدار الفاتورة" }, { status: 409 });
    }

    // رفض القيم غير الصالحة صراحةً بدل تجاهلها بصمت
    for (const line of order.lines) {
      const raw = requestedQuantities[line.id];
      if (raw === undefined) continue;
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) {
        return NextResponse.json({ error: `كمية غير صالحة لصنف «${line.itemName}»` }, { status: 422 });
      }
    }

    const planned = order.lines
      .map((line) => {
        const remaining = Number(line.quantity) - Number(line.invoicedQuantity);
        const raw = requestedQuantities[line.id];
        const quantity = raw === undefined ? remaining : Number(raw);
        return { line, remaining, quantity };
      })
      .filter((x) => x.remaining > 0.0001 && x.quantity > 0.0001);

    if (planned.length === 0) {
      return NextResponse.json({ error: "أمر البيع مفوّتر بالكامل" }, { status: 409 });
    }
    for (const item of planned) {
      if (!Number.isFinite(item.quantity) || item.quantity > item.remaining + 0.0001) {
        return NextResponse.json({
          error: `الكمية المطلوبة للصنف «${item.line.itemName}» تتجاوز المتبقي (${item.remaining})`,
        }, { status: 422 });
      }
    }

    const allInvoiced = order.lines.every((line) => {
      const picked = planned.find((p) => p.line.id === line.id)?.quantity ?? 0;
      return Number(line.invoicedQuantity) + picked >= Number(line.quantity) - 0.0001;
    });

    // إصدار الفاتورة وتحديث حالة الطلب في معاملة واحدة — لا فاتورة بلا تحديث ولا العكس
    const result = await prisma.$transaction(async (tx) => {
      const issued = await issueInvoice({
        tenantId: order.tenantId,
        branchId: order.branchId,
        cashierId: user.id,
        customerId: order.customerId,
        type: order.customer?.vatNumber ? "STANDARD" : "SIMPLIFIED",
        paymentMethod,
        pricesIncludeVat: false, // أسعار أوامر البيع صافية قبل الضريبة
        notes: order.notes ?? undefined,
        lines: planned.map(({ line, quantity }) => ({
          productId: line.productId,
          name: line.itemName,
          code: line.itemCode,
          barcode: line.itemCode,
          quantity,
          unitPrice: Number(line.unitPrice),
          // الخصم مسطّح على السطر كاملًا → يُنسَب لكمية هذه الفاتورة فقط
          discountAmount: round2(Number(line.discountAmount) * (quantity / Number(line.quantity))),
          taxRate: Number(line.taxRate),
        })),
      }, tx);

      await tx.invoice.update({
        where: { id: issued.invoiceId },
        data: { salesOrderId: order.id },
      });
      for (const { line, quantity } of planned) {
        await tx.salesOrderLine.update({
          where: { id: line.id },
          data: { invoicedQuantity: { increment: quantity } },
        });
      }
      await tx.salesOrder.update({
        where: { id: order.id },
        data: { status: allInvoiced ? "INVOICED" : "PARTIALLY_INVOICED" },
      });
      if (order.stockReserved) {
        await adjustReserved(
          tx,
          order.tenantId,
          order.branchId,
          planned.map(({ line, quantity }) => ({ productId: line.productId, quantity })),
          -1,
        );
      }
      return issued;
    });

    return NextResponse.json({
      ...result,
      salesOrderId: order.id,
      orderStatus: allInvoiced ? "INVOICED" : "PARTIALLY_INVOICED",
      invoicedLines: planned.length,
    }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
