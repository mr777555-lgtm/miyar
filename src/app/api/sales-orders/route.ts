import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { calculateDocument } from "@/lib/documents";
import { fxDocumentFields, resolveDocumentCurrency } from "@/lib/exchange-rates";
import { documentNumber } from "@/lib/sequence";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { assertOwned } from "@/lib/tenant";
import { createSalesOrderSchema } from "@/validators/document";

/** GET /api/sales-orders */
export async function GET() {
  try {
    const user = await requireAuth(undefined, { capability: "salesOrders.view" });
    const orders = await prisma.salesOrder.findMany({
      where: { tenantId: user.tenantId },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        customer: { select: { name: true, nameAr: true } },
        quotation: { select: { number: true } },
        _count: { select: { lines: true, invoices: true } },
      },
    });
    return NextResponse.json({ salesOrders: orders });
  } catch (error) {
    return apiError(error);
  }
}

/** POST /api/sales-orders */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "salesOrders.manage" });
    const parsed = createSalesOrderSchema.safeParse(await request.json());
    if (!parsed.success) {
      const message = parsed.error.issues.map((i) => i.message).filter((m, i, a) => a.indexOf(m) === i).join("، ");
      return NextResponse.json({ error: message || "بيانات غير صالحة", details: parsed.error.flatten() }, { status: 422 });
    }
    const body = parsed.data;
    await assertOwned(user.tenantId, {
      customer: [body.customerId],
      quotation: [body.quotationId],
      product: body.lines.map((l) => l.productId),
    });
    const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId } });
    const vatRate = body.vatRate ?? Number(tenant.vatRate);
    const calc = calculateDocument(body.lines, vatRate);
    const year = new Date(body.orderDate).getFullYear();
    if (!user.branchId) return NextResponse.json({ error: "لا يوجد فرع نشط للمستخدم" }, { status: 422 });
    const branchId = user.branchId;

    const order = await prisma.$transaction(async (tx) => {
      const number = await documentNumber(tx, user.tenantId, "salesOrder", year);
      const fx = await resolveDocumentCurrency(tx, user.tenantId, body.currency, body.rateDate ?? body.orderDate);
      return tx.salesOrder.create({
      data: {
        tenantId: user.tenantId,
        branchId,
        customerId: body.customerId,
        quotationId: body.quotationId ?? null,
        number,
        orderDate: new Date(body.orderDate),
        deliveryDate: body.deliveryDate ? new Date(body.deliveryDate) : null,
        status: "DRAFT",
        paymentMethod: body.paymentMethod ?? "CASH",
        notes: body.notes ?? null,
        currency: "SAR",
        ...fxDocumentFields(fx, calc.total),
        subtotal: calc.subtotal,
        discountAmount: calc.discountAmount,
        vatRate,
        vatAmount: calc.vatAmount,
        total: calc.total,
        lines: {
          create: calc.lines.map((line) => ({
            productId: line.productId,
            lineNumber: line.lineNumber,
            itemName: line.itemName,
            itemCode: line.itemCode,
            description: line.description,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            discountAmount: line.discountAmount,
            taxRate: line.taxRate,
            taxAmount: line.taxAmount,
            lineTotal: line.lineTotal,
          })),
        },
      },
      });
    });

    return NextResponse.json({ salesOrderId: order.id, number: order.number }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
