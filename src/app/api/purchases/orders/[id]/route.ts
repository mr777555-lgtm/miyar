import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { resolveBranchReadScope } from "@/lib/branch-scope";
import { prisma } from "@/lib/prisma";
import { assertCancellable, assertPurchaseTransition } from "@/lib/purchasing";
import { requireAuth } from "@/lib/rbac";
import { logTxAudit } from "@/lib/security/audit-log";
import { logTxEvent, requestContext } from "@/lib/security/audit";

type Params = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  status: z.enum(["APPROVED", "CANCELLED"]),
});

/** GET /api/purchases/orders/:id */
export async function GET(_request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "purchase.view" });
    const { id } = await params;
    const branchId = await resolveBranchReadScope(user);
    const order = await prisma.purchaseOrder.findFirst({
      where: { id, tenantId: user.tenantId, ...(branchId ? { branchId } : {}) },
      include: {
        supplier: { select: { name: true, nameAr: true, vatNumber: true } },
        branch: { select: { name: true, nameAr: true } },
        lines: { orderBy: { lineNumber: "asc" } },
      },
    });
    if (!order) return NextResponse.json({ error: "أمر الشراء غير موجود" }, { status: 404 });
    // الكمية المحجوزة بفاتورة مورد مرحّلة؛ تُعرض حتى لا تُفوتر الكمية نفسها مرتين.
    const invoicedRows = await prisma.supplierInvoiceLine.findMany({
      where: {
        supplierInvoice: { tenantId: user.tenantId, status: "POSTED" },
        purchaseOrderLineId: { in: order.lines.map((line) => line.id) },
      },
      select: { purchaseOrderLineId: true, quantity: true },
    });
    const invoiced = new Map<string, number>();
    for (const row of invoicedRows) {
      const id = row.purchaseOrderLineId;
      invoiced.set(id, (invoiced.get(id) ?? 0) + Number(row.quantity));
    }
    return NextResponse.json({
      purchaseOrder: {
        ...order,
        lines: order.lines.map((line) => ({
          ...line,
          invoicedQuantity: invoiced.get(line.id) ?? 0,
        })),
      },
    });
  } catch (error) {
    return apiError(error);
  }
}

/** PATCH /api/purchases/orders/:id — اعتماد أو إلغاء قبل الاستلام */
export async function PATCH(request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "purchase.manage" });
    const { id } = await params;
    const parsed = patchSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: "حالة غير صالحة" }, { status: 422 });
    const target = parsed.data.status;
    const auditCtx = await requestContext();

    const exists = await prisma.purchaseOrder.findFirst({
      where: { id, tenantId: user.tenantId },
      select: { id: true },
    });
    if (!exists) return NextResponse.json({ error: "أمر الشراء غير موجود" }, { status: 404 });

    const order = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`purchase-order:${id}`})::bigint)`;
      const current = await tx.purchaseOrder.findUniqueOrThrow({
        where: { id },
        include: { lines: { select: { receivedQuantity: true } } },
      });
      await resolveBranchReadScope(user, current.branchId);

      const received = current.lines.reduce((sum, line) => sum + Number(line.receivedQuantity), 0);
      if (target === "CANCELLED") assertCancellable(current.status as Parameters<typeof assertCancellable>[0], received);
      else assertPurchaseTransition(current.status as Parameters<typeof assertPurchaseTransition>[0], target);

      const updated = await tx.purchaseOrder.update({ where: { id }, data: { status: target } });
      await logTxEvent(tx, {
        ...auditCtx,
        type: target === "APPROVED" ? "PURCHASE_ORDER_APPROVED" : "PURCHASE_ORDER_CANCELLED",
        severity: "info",
        tenantId: user.tenantId,
        detail: `أمر الشراء ${updated.number} → ${target} بواسطة ${user.id}`,
        source: "purchasing",
      });
      await logTxAudit(tx, {
        tenantId: user.tenantId,
        userId: user.id,
        action: target === "APPROVED" ? "PURCHASE_ORDER_APPROVED" : "PURCHASE_ORDER_CANCELLED",
        entity: "PurchaseOrder",
        entityId: id,
        changes: { from: current.status, to: target },
        ip: auditCtx.ip,
        userAgent: auditCtx.userAgent,
      });
      return updated;
    });

    return NextResponse.json({ purchaseOrder: order });
  } catch (error) {
    return apiError(error);
  }
}
