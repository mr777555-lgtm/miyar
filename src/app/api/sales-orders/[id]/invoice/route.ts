import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { dateKeyOf } from "@/lib/exchange-rates";
import { readIdempotencyKey, withIdempotency } from "@/lib/idempotency";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { adjustReserved } from "@/lib/stock";
import { round2 } from "@/lib/utils";
import { issueInvoice, type IssueInvoiceResult } from "@/lib/zatca";

type Params = { params: Promise<{ id: string }> };

type InvoiceFromOrderResult = IssueInvoiceResult & {
  salesOrderId: string;
  orderStatus: "INVOICED" | "PARTIALLY_INVOICED";
  invoicedLines: number;
};

/** POST /api/sales-orders/[id]/invoice — إصدار فاتورة ZATCA من أمر البيع */
export async function POST(request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "invoices.create" });
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const paymentMethod = body?.paymentMethod ?? "CASH";
    if (!["CASH", "CARD", "BANK_TRANSFER", "APPLE_PAY", "OTHER"].includes(paymentMethod)) {
      throw new HttpError(422, "وسيلة الدفع غير صالحة");
    }
    const idemKey = readIdempotencyKey(body?.idempotencyKey ?? request.headers.get("idempotency-key"));
    const rawQuantities = body?.quantities;
    const requestedQuantities: Record<string, number> =
      rawQuantities && typeof rawQuantities === "object" && !Array.isArray(rawQuantities) ? rawQuantities : {};

    const exists = await prisma.salesOrder.findFirst({
      where: { id, tenantId: user.tenantId },
      select: { id: true },
    });
    if (!exists) return NextResponse.json({ error: "أمر البيع غير موجود" }, { status: 404 });

    const { value, replayed } = await prisma.$transaction(async (tx) => {
      // منع الفوترة المزدوجة عند إرسال الطلب مرتين في نفس اللحظة:
      // قفل استشارة على الطلب + إعادة قراءة الحالة داخل المعاملة.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order:${id}`})::bigint)`;

      return withIdempotency(tx, user.tenantId, idemKey, "order.invoice", async () => {
        const order = await tx.salesOrder.findUniqueOrThrow({
          where: { id },
          include: { customer: true, lines: { orderBy: { lineNumber: "asc" } } },
        });
        if (!["CONFIRMED", "PARTIALLY_INVOICED"].includes(order.status)) {
          throw new HttpError(409, "يجب تأكيد أمر البيع قبل إصدار الفاتورة");
        }

        for (const line of order.lines) {
          const raw = requestedQuantities[line.id];
          if (raw === undefined) continue;
          const n = Number(raw);
          if (!Number.isFinite(n) || n < 0) {
            throw new HttpError(422, `كمية غير صالحة لصنف «${line.itemName}»`);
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

        if (planned.length === 0) throw new HttpError(409, "أمر البيع مفوّتر بالكامل");
        for (const item of planned) {
          if (!Number.isFinite(item.quantity) || item.quantity > item.remaining + 0.0001) {
            throw new HttpError(
              422,
              `الكمية المطلوبة للصنف «${item.line.itemName}» تتجاوز المتبقي (${item.remaining})`,
            );
          }
        }

        const allInvoiced = order.lines.every((line) => {
          const picked = planned.find((p) => p.line.id === line.id)?.quantity ?? 0;
          return Number(line.invoicedQuantity) + picked >= Number(line.quantity) - 0.0001;
        });

        // سعر الأمر هو المُثبَّت وقت إنشاء الأمر؛ لا يُعاد حلّه بسعر جديد عند الفوترة.
        const foreignFx =
          order.documentCurrency !== "SAR" && order.fxEffectiveDate && order.fxSource
            ? {
                currency: order.documentCurrency,
                rateToSar: Number(order.fxRateToSar),
                effectiveDate: dateKeyOf(order.fxEffectiveDate),
                source: order.fxSource,
              }
            : undefined;

        const issued = await issueInvoice({
          tenantId: order.tenantId,
          branchId: order.branchId,
          cashierId: user.id,
          customerId: order.customerId,
          type: order.customer?.vatNumber ? "STANDARD" : "SIMPLIFIED",
          paymentMethod,
          pricesIncludeVat: false, // أسعار أوامر البيع صافية قبل الضريبة
          respectReservation: false, // الكمية محجوزة لهذا الأمر وتُستهلك هنا
          fx: foreignFx,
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
        const orderStatus = allInvoiced ? "INVOICED" : "PARTIALLY_INVOICED";
        await tx.salesOrder.update({
          where: { id: order.id },
          data: { status: orderStatus },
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
        return {
          ...issued,
          salesOrderId: order.id,
          orderStatus,
          invoicedLines: planned.length,
        } satisfies InvoiceFromOrderResult;
      });
    });

    return NextResponse.json({ ...value, replayed }, { status: replayed ? 200 : 201 });
  } catch (error) {
    return apiError(error);
  }
}
