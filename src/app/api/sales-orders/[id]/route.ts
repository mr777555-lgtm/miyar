import type { SalesOrderStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { adjustReserved } from "@/lib/stock";
import { canTransition, isManualOrderStatus, reservationDelta } from "@/lib/sales-orders";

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

/** PATCH /api/sales-orders/[id] — تأكيد/إلغاء/تسليم مع حجز مخزون متسق */
export async function PATCH(request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "salesOrders.manage" });
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const requested = body?.status;
    if (typeof requested !== "string" || !isManualOrderStatus(requested)) {
      return NextResponse.json(
        { error: "حالة أمر البيع غير صالحة — PARTIALLY_INVOICED وINVOICED تُحدَّثان عند الفوترة" },
        { status: 422 },
      );
    }
    const next: SalesOrderStatus = requested;

    await prisma.$transaction(async (tx) => {
      // منع تأكيد/إلغاء الطلب مرتين بالتوازي مع حجز المخزون
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order:${id}`})::bigint)`;
      const order = await tx.salesOrder.findFirst({
        where: { id, tenantId: user.tenantId },
        include: { lines: true, invoices: { select: { id: true } } },
      });
      if (!order) throw new HttpError(404, "أمر البيع غير موجود");

      if (!canTransition(order.status, next)) {
        throw new HttpError(409, `لا يمكن تغيير حالة أمر البيع من ${order.status} إلى ${next}`);
      }
      // الإلغاء بعد إصدار فاتورة يترك قيدًا محاسبيًا بلا عكس — ممنوع صراحةً
      if (next === "CANCELLED" && order.invoices.length > 0) {
        throw new HttpError(409, "لا يمكن إلغاء أمر فوّتر جزئيًا أو كليًا");
      }

      const delta = reservationDelta(order.status, next);
      // التأكيد أول مرة يجب أن يحجز فعلياً؛ لا يشترط أن يكون stockReserved مفعّلاً مسبقاً.
      if (delta !== 0 && (delta === 1 || order.stockReserved)) {
        await adjustReserved(
          tx,
          order.tenantId,
          order.branchId,
          order.lines.map((line) => ({
            productId: line.productId,
            // عند الإلغاء نحرّر المتبقي فقط الذي لم يُصدر له فاتورة بعد
            quantity: delta === -1
              ? Math.max(0, Number(line.quantity) - Number(line.invoicedQuantity))
              : Number(line.quantity),
          })),
          delta,
        );
      }

      await tx.salesOrder.update({
        where: { id: order.id },
        data: {
          status: next,
          stockReserved: delta === 1 ? true : delta === -1 ? false : order.stockReserved,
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
