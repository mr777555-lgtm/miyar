import type { SalesOrderStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { adjustReserved } from "@/lib/stock";
import { documentStatusSchema } from "@/validators/document";

type Params = { params: Promise<{ id: string }> };

/** GET /api/sales-orders/[id] */
export async function GET(_request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "salesOrders.view" });
    const { id } = await params;
    const order = await prisma.salesOrder.findFirst({
      where: { id, tenantId: user.tenantId },
      include: {
        customer: true,
        tenant: { select: { name: true, nameAr: true, vatNumber: true, crNumber: true, address: true } },
        quotation: { select: { number: true } },
        lines: { orderBy: { lineNumber: "asc" } },
        invoices: { select: { id: true, invoiceNumber: true, totalIncludingVat: true } },
      },
    });
    if (!order) return NextResponse.json({ error: "غير موجود" }, { status: 404 });
    return NextResponse.json({ salesOrder: order });
  } catch (error) {
    return apiError(error);
  }
}

/** PATCH /api/sales-orders/[id] — تأكيد/إلغاء/تسليم مع إدارة الحجز */
export async function PATCH(request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "salesOrders.manage" });
    const { id } = await params;
    const parsed = documentStatusSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "حالة غير صالحة" }, { status: 422 });

    const next = parsed.data.status as SalesOrderStatus;
    if (["PARTIALLY_INVOICED", "INVOICED"].includes(next)) {
      return NextResponse.json({ error: "تُحدَّث هذه الحالات تلقائيًا عند إصدار الفاتورة" }, { status: 409 });
    }

    const order = await prisma.salesOrder.findFirst({
      where: { id, tenantId: user.tenantId },
      include: { lines: true },
    });
    if (!order) return NextResponse.json({ error: "غير موجود" }, { status: 404 });

    await prisma.$transaction(async (tx) => {
      const reserving = next === "CONFIRMED" && !order.stockReserved;
      const releasing = next === "CANCELLED" && order.stockReserved;

      if (reserving || releasing) {
        await adjustReserved(
          tx,
          order.tenantId,
          order.branchId,
          order.lines.map((l) => ({ productId: l.productId, quantity: Number(l.quantity) })),
          reserving ? 1 : -1,
        );
      }

      await tx.salesOrder.update({
        where: { id: order.id },
        data: {
          status: next,
          stockReserved: reserving ? true : releasing ? false : order.stockReserved,
        },
      });
    });

    return NextResponse.json({ ok: true, status: next });
  } catch (error) {
    return apiError(error);
  }
}

/** DELETE /api/sales-orders/[id] — المسودة فقط */
export async function DELETE(_request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "salesOrders.manage" });
    const { id } = await params;
    const result = await prisma.salesOrder.deleteMany({
      where: { id, tenantId: user.tenantId, status: "DRAFT" },
    });
    if (!result.count) return NextResponse.json({ error: "يمكن حذف المسودات فقط" }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
