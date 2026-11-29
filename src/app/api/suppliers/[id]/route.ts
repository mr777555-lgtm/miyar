import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { logTxAudit } from "@/lib/security/audit-log";
import { logTxEvent, requestContext } from "@/lib/security/audit";
import { assertOwned } from "@/lib/tenant";
import { createSupplierSchema } from "@/validators/document";

type Params = { params: Promise<{ id: string }> };

const patchSchema = createSupplierSchema.partial().refine(
  (data) => Object.keys(data).some((key) => key !== "idempotencyKey"),
  "لا توجد بيانات للتعديل",
);

/** PATCH /api/suppliers/:id — تعديل بيانات المورد أو إيقافه (لا حذف يحفظ السجل) */
export async function PATCH(request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "purchase.manage" });
    const { id } = await params;
    const parsed = patchSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      const message = parsed.error.issues.map((issue) => issue.message).filter((m, i, a) => a.indexOf(m) === i).join("، ");
      return NextResponse.json({ error: message || "بيانات غير صالحة" }, { status: 422 });
    }
    await assertOwned(user.tenantId, { supplier: [id] });
    const body = parsed.data;
    const auditCtx = await requestContext();

    const supplier = await prisma.$transaction(async (tx) => {
      const data = {
        ...(body.name !== undefined ? { name: body.name.trim() } : {}),
        ...(body.nameAr !== undefined ? { nameAr: body.nameAr?.trim() || null } : {}),
        ...(body.vatNumber !== undefined ? { vatNumber: body.vatNumber || null } : {}),
        ...(body.crNumber !== undefined ? { crNumber: body.crNumber?.trim() || null } : {}),
        ...(body.contactName !== undefined ? { contactName: body.contactName?.trim() || null } : {}),
        ...(body.phone !== undefined ? { phone: body.phone?.trim() || null } : {}),
        ...(body.email !== undefined ? { email: body.email?.trim() || null } : {}),
        ...(body.address !== undefined ? { address: body.address?.trim() || null } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
      };
      const updated = await tx.supplier.update({ where: { id }, data });
      await logTxEvent(tx, {
        ...auditCtx,
        type: "SUPPLIER_UPDATED",
        severity: "info",
        tenantId: user.tenantId,
        detail: `تعديل المورد ${id} بواسطة ${user.id}`,
        source: "purchasing",
      });
      await logTxAudit(tx, {
        tenantId: user.tenantId,
        userId: user.id,
        action: "SUPPLIER_UPDATED",
        entity: "Supplier",
        entityId: id,
        changes: data as Record<string, unknown>,
        ip: auditCtx.ip,
        userAgent: auditCtx.userAgent,
      });
      return updated;
    });

    return NextResponse.json({ supplier: { id: supplier.id, name: supplier.name, isActive: supplier.isActive } });
  } catch (error) {
    return apiError(error);
  }
}
