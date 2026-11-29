import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { resolveBranchReadScope } from "@/lib/branch-scope";
import { calculateDocument } from "@/lib/documents";
import { readIdempotencyKey, withIdempotency } from "@/lib/idempotency";
import { paginationMeta, parsePaging } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { documentNumber } from "@/lib/sequence";
import { logTxAudit } from "@/lib/security/audit-log";
import { logTxEvent, requestContext } from "@/lib/security/audit";
import { assertOwned } from "@/lib/tenant";
import { createPurchaseOrderSchema } from "@/validators/document";

/** GET /api/purchases/orders */
export async function GET(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "purchase.view" });
    const { searchParams } = new URL(request.url);
    const paging = parsePaging(searchParams, 100, 500);
    const rawBranchId = searchParams.get("branchId");
    const branchId = await resolveBranchReadScope(user, rawBranchId);
    const where = {
      tenantId: user.tenantId,
      ...(branchId ? { branchId } : {}),
    };
    const [orders, total] = await Promise.all([
      prisma.purchaseOrder.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: paging.take,
        skip: paging.skip,
        select: {
          id: true, number: true, status: true, orderDate: true, expectedDate: true,
          total: true, receivedAt: true,
          supplier: { select: { name: true, nameAr: true } },
          branch: { select: { name: true, nameAr: true } },
          _count: { select: { lines: true } },
        },
      }),
      prisma.purchaseOrder.count({ where }),
    ]);
    return NextResponse.json({ purchaseOrders: orders, pagination: paginationMeta(total, paging) });
  } catch (error) {
    return apiError(error);
  }
}

/** POST /api/purchases/orders */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "purchase.manage" });
    const parsed = createPurchaseOrderSchema.safeParse(await request.json());
    if (!parsed.success) {
      const message = parsed.error.issues.map((i) => i.message).filter((m, i, a) => a.indexOf(m) === i).join("، ");
      return NextResponse.json({ error: message || "بيانات غير صالحة", details: parsed.error.flatten() }, { status: 422 });
    }
    const body = parsed.data;
    if (!user.branchId) return NextResponse.json({ error: "لا يوجد فرع نشط للمستخدم" }, { status: 422 });
    await assertOwned(user.tenantId, {
      supplier: [body.supplierId],
      branch: [user.branchId],
      product: body.lines.map((line) => line.productId),
    });
    const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId } });
    const vatRate = body.vatRate ?? Number(tenant.vatRate);
    const calc = calculateDocument(body.lines, vatRate);
    const idemKey = readIdempotencyKey(body.idempotencyKey ?? request.headers.get("idempotency-key"));
    const auditCtx = await requestContext();
    const year = Number(body.orderDate.slice(0, 4));

    const { value, replayed } = await prisma.$transaction(async (tx) =>
      withIdempotency(tx, user.tenantId, idemKey, "purchaseOrder.create", async () => {
        const number = await documentNumber(tx, user.tenantId, "purchaseOrder", year);
        const order = await tx.purchaseOrder.create({
          data: {
            tenantId: user.tenantId,
            branchId: user.branchId!,
            supplierId: body.supplierId,
            number,
            orderDate: new Date(`${body.orderDate}T00:00:00Z`),
            expectedDate: body.expectedDate ? new Date(`${body.expectedDate}T00:00:00Z`) : null,
            status: "DRAFT",
            reference: body.reference?.trim() || null,
            notes: body.notes?.trim() || null,
            currency: tenant.currency,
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
        await logTxEvent(tx, {
          ...auditCtx,
          type: "PURCHASE_ORDER_CREATED",
          severity: "info",
          tenantId: user.tenantId,
          detail: `أمر شراء ${number} بواسطة ${user.id}`,
          source: "purchasing",
        });
        await logTxAudit(tx, {
          tenantId: user.tenantId,
          userId: user.id,
          action: "PURCHASE_ORDER_CREATED",
          entity: "PurchaseOrder",
          entityId: order.id,
          changes: { number, supplierId: body.supplierId, total: calc.total },
          ip: auditCtx.ip,
          userAgent: auditCtx.userAgent,
        });
        return { purchaseOrderId: order.id, number, status: order.status as string };
      }),
    );

    return NextResponse.json({ ...value, replayed }, { status: replayed ? 200 : 201 });
  } catch (error) {
    return apiError(error);
  }
}
