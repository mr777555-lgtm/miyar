import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { readIdempotencyKey, withIdempotency } from "@/lib/idempotency";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { logTxAudit } from "@/lib/security/audit-log";
import { logTxEvent, requestContext } from "@/lib/security/audit";
import { createSupplierSchema } from "@/validators/document";

/** GET /api/suppliers — الموردون على مستوى الشركة (لا فرع لهم) */
export async function GET(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "purchase.view" });
    const { searchParams } = new URL(request.url);
    const q = (searchParams.get("q") ?? "").trim().slice(0, 120);
    const suppliers = await prisma.supplier.findMany({
      where: {
        tenantId: user.tenantId,
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: "insensitive" as const } },
                { nameAr: { contains: q, mode: "insensitive" as const } },
                { vatNumber: { contains: q } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: {
        id: true, name: true, nameAr: true, vatNumber: true, crNumber: true,
        contactName: true, phone: true, email: true, isActive: true,
      },
    });
    return NextResponse.json({ suppliers });
  } catch (error) {
    return apiError(error);
  }
}

/** POST /api/suppliers */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "purchase.manage" });
    const parsed = createSupplierSchema.safeParse(await request.json());
    if (!parsed.success) {
      const message = parsed.error.issues.map((i) => i.message).filter((m, i, a) => a.indexOf(m) === i).join("، ");
      return NextResponse.json({ error: message || "بيانات غير صالحة", details: parsed.error.flatten() }, { status: 422 });
    }
    const body = parsed.data;
    const idemKey = readIdempotencyKey(body.idempotencyKey ?? request.headers.get("idempotency-key"));
    const auditCtx = await requestContext();

    const { value, replayed } = await prisma.$transaction(async (tx) =>
      withIdempotency(tx, user.tenantId, idemKey, "supplier.create", async () => {
        const supplier = await tx.supplier.create({
          data: {
            tenantId: user.tenantId,
            name: body.name.trim(),
            nameAr: body.nameAr?.trim() || null,
            vatNumber: body.vatNumber || null,
            crNumber: body.crNumber?.trim() || null,
            contactName: body.contactName?.trim() || null,
            phone: body.phone?.trim() || null,
            email: body.email?.trim() || null,
            address: body.address?.trim() || null,
            isActive: body.isActive ?? true,
          },
        });
        await logTxEvent(tx, {
          ...auditCtx,
          type: "SUPPLIER_CREATED",
          severity: "info",
          tenantId: user.tenantId,
          detail: `مورد جديد ${supplier.id} بواسطة ${user.id}`,
          source: "purchasing",
        });
        await logTxAudit(tx, {
          tenantId: user.tenantId,
          userId: user.id,
          action: "SUPPLIER_CREATED",
          entity: "Supplier",
          entityId: supplier.id,
          changes: { name: supplier.name, vatNumber: supplier.vatNumber },
          ip: auditCtx.ip,
          userAgent: auditCtx.userAgent,
        });
        return { supplierId: supplier.id, name: supplier.name };
      }),
    );

    return NextResponse.json({ ...value, replayed }, { status: replayed ? 200 : 201 });
  } catch (error) {
    return apiError(error);
  }
}
