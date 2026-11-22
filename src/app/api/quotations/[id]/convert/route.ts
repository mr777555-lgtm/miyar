import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { documentNumber } from "@/lib/documents";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

type Params = { params: Promise<{ id: string }> };

/** POST /api/quotations/[id]/convert — تحويل عرض السعر إلى أمر بيع */
export async function POST(_request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "salesOrders.manage" });
    const { id } = await params;
    const quote = await prisma.quotation.findFirst({
      where: { id, tenantId: user.tenantId },
      include: { lines: { orderBy: { lineNumber: "asc" } } },
    });
    if (!quote) return NextResponse.json({ error: "عرض السعر غير موجود" }, { status: 404 });
    if (["CANCELLED", "REJECTED", "EXPIRED", "CONVERTED"].includes(quote.status)) {
      return NextResponse.json({ error: "لا يمكن تحويل عرض سعر بهذه الحالة" }, { status: 409 });
    }

    const order = await prisma.$transaction(async (tx) => {
      const year = new Date().getFullYear();
      const count = await tx.salesOrder.count({
        where: { tenantId: user.tenantId, number: { startsWith: `SO-${year}-` } },
      });
      const created = await tx.salesOrder.create({
        data: {
          tenantId: quote.tenantId,
          branchId: quote.branchId,
          customerId: quote.customerId,
          quotationId: quote.id,
          number: documentNumber("SO", year, count + 1),
          orderDate: new Date(),
          deliveryDate: null,
          status: "DRAFT",
          paymentMethod: "CASH",
          notes: quote.notes,
          currency: quote.currency,
          subtotal: quote.subtotal,
          discountAmount: quote.discountAmount,
          vatRate: quote.vatRate,
          vatAmount: quote.vatAmount,
          total: quote.total,
          lines: {
            create: quote.lines.map((line) => ({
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
      await tx.quotation.update({ where: { id: quote.id }, data: { status: "CONVERTED" } });
      return created;
    });

    return NextResponse.json({ salesOrderId: order.id, number: order.number }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
