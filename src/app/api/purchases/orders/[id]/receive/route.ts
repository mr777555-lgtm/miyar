import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { resolveBranchReadScope } from "@/lib/branch-scope";
import { readIdempotencyKey, withIdempotency } from "@/lib/idempotency";
import { prisma } from "@/lib/prisma";
import { receivePurchaseOrderTx } from "@/lib/purchase-receipt";
import { requireAuth } from "@/lib/rbac";
import { logTxAudit } from "@/lib/security/audit-log";
import { logTxEvent, requestContext } from "@/lib/security/audit";
import { receivePurchaseOrderSchema } from "@/validators/document";

type Params = { params: Promise<{ id: string }> };

/** POST /api/purchases/orders/:id/receive — استلام جزئي أو كامل يقيد المخزون */
export async function POST(request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "purchase.manage" });
    const { id } = await params;
    const parsed = receivePurchaseOrderSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: "بيانات الاستلام غير صالحة" }, { status: 422 });
    const body = parsed.data;
    const idemKey = readIdempotencyKey(body.idempotencyKey ?? request.headers.get("idempotency-key"));
    const auditCtx = await requestContext();

    const exists = await prisma.purchaseOrder.findFirst({
      where: { id, tenantId: user.tenantId },
      select: { id: true },
    });
    if (!exists) return NextResponse.json({ error: "أمر الشراء غير موجود" }, { status: 404 });

    const { value, replayed } = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`purchase-order:${id}`})::bigint)`;

      return withIdempotency(tx, user.tenantId, idemKey, "purchaseOrder.receive", async () => {
        const branch = await tx.purchaseOrder.findUniqueOrThrow({
          where: { id },
          select: { branchId: true },
        });
        await resolveBranchReadScope(user, branch.branchId);

        const result = await receivePurchaseOrderTx(tx, id, body.quantities ?? {}, body.note);

        await logTxEvent(tx, {
          ...auditCtx,
          type: "PURCHASE_ORDER_RECEIVED",
          severity: "info",
          tenantId: user.tenantId,
          detail: `استلام ${result.receivedLines} صنفاً للأمر ${result.order.number} بواسطة ${user.id}`,
          source: "purchasing",
        });
        await logTxAudit(tx, {
          tenantId: user.tenantId,
          userId: user.id,
          action: "PURCHASE_ORDER_RECEIVED",
          entity: "PurchaseOrder",
          entityId: id,
          changes: {
            number: result.order.number,
            status: result.status,
            branches: [result.order.branchId],
            received: result.received,
          },
          ip: auditCtx.ip,
          userAgent: auditCtx.userAgent,
        });

        return {
          purchaseOrderId: id,
          number: result.order.number,
          status: result.status as string,
          receivedLines: result.receivedLines,
          stockMovements: result.stockMovements,
        };
      });
    });

    return NextResponse.json({ ...value, replayed }, { status: replayed ? 200 : 201 });
  } catch (error) {
    return apiError(error);
  }
}
