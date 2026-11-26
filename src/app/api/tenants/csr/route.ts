import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { assertTenantAccess } from "@/lib/tenants";
import { logSecurityEvent } from "@/lib/security/audit";
import { generateCompanyCsr, type CsrCurve, type ZatcaEnvironment } from "@/lib/zatca/csr";
import { storePendingPrivateKey } from "@/lib/zatca/pending-key";

const schema = z.object({
  tenantId: z.string().uuid().optional(),
  branchId: z.string().uuid().optional(),
  environment: z.enum(["sandbox", "production"]).optional(),
  curve: z.enum(["secp256k1", "P-256"]).optional(),
});

/** توليد CSR من بيانات التسجيل الخاصة بالشركة + بيانات الجهاز/الفرع */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(["ADMIN"], { allowInactive: true, capability: "zatca.manage" });
    const body = await request.json().catch(() => ({}));
    const parsed = schema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 422 });

    const tenantId = parsed.data.tenantId ?? user.activeTenantId ?? user.tenantId;
    await assertTenantAccess(user.id, tenantId, Boolean(user.isPlatformAdmin));

    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        vatNumber: true,
        crNumber: true,
        country: true,
        name: true,
        nameAr: true,
        address: true,
        status: true,
        zatcaEnvironment: true,
      },
    });
    if (!tenant) throw new Error("TENANT_NOT_FOUND");
    if (tenant.status === "SUSPENDED") throw new Error("TENANT_SUSPENDED");
    if (!/^\d{15}$/.test(tenant.vatNumber)) throw new Error("INVALID_VAT");
    if (tenant.crNumber && !/^\d{6,20}$/.test(tenant.crNumber)) throw new Error("INVALID_CR");
    if (tenant.address.trim().length < 10) throw new Error("INVALID_ADDRESS");

    const branch = parsed.data.branchId
      ? await prisma.branch.findFirst({
          where: { id: parsed.data.branchId, tenantId },
          select: { id: true, name: true, nameAr: true, deviceName: true, serialNumber: true },
        })
      : await prisma.branch.findFirst({
          where: { tenantId },
          orderBy: { code: "asc" },
          select: { id: true, name: true, nameAr: true, deviceName: true, serialNumber: true },
        });
    if (!branch) throw new Error("NO_ACTIVE_BRANCH");

    const environment = (parsed.data.environment ?? tenant.zatcaEnvironment) as ZatcaEnvironment;
    const curve = (parsed.data.curve ?? "secp256k1") as CsrCurve;

    const result = generateCompanyCsr(
      {
        country: tenant.country || "SA",
        organization: tenant.nameAr || tenant.name,
        organizationalUnit: branch.nameAr || branch.name,
        commonName: branch.deviceName || branch.serialNumber || branch.name,
        serialNumber: tenant.crNumber,
        uid: tenant.vatNumber,
      },
      { environment, curve },
    );

    // المفتاح الخاص لا يخرج من الخادم: يُحفظ مشفّراً لاستعماله في onboarding.
    await storePendingPrivateKey(tenantId, branch.id, result.privateKeyPem);

    await logSecurityEvent({
      type: "CSR_GENERATED",
      severity: "warning",
      detail: `CSR لشركة برقم ضريبي ${tenant.vatNumber} وفرع ${branch.name} (${environment}) — المفتاح الخاص محفوظ مشفّراً`,
      source: "api",
      tenantId,
    });

    const { privateKeyPem: _privateKeyPem, ...publicResult } = result;
    return NextResponse.json({ ...publicResult, keyStored: true });
  } catch (error) {
    return apiError(error);
  }
}
