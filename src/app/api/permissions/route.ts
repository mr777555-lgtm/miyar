import type { UserRole } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import {
  CAPABILITIES,
  DEFAULT_CAPABILITIES,
  normalizeCapabilities,
  type CapabilityKey,
} from "@/lib/capabilities";
import { prisma } from "@/lib/prisma";
import { requireAuth, requirePlatformAdmin } from "@/lib/rbac";
import { logTxEvent } from "@/lib/security/audit";
import { assertTenantAccess } from "@/lib/tenants";
import { USER_ROLES } from "@/lib/roles";

const roles = USER_ROLES;

const setSchema = z.object({
  tenantId: z.string().uuid(),
  role: z.enum(roles),
  capabilities: z.record(z.string(), z.boolean()),
});

const resetSchema = z.object({
  tenantId: z.string().uuid(),
  role: z.enum(roles),
});

async function readMatrix(tenantId: string) {
  const rows = await prisma.roleCapability.findMany({
    where: { tenantId },
    select: { role: true, capabilities: true, updatedAt: true },
  });
  return roles.map((role) => {
    const row = rows.find((item) => item.role === role);
    return {
      role,
      capabilities: row
        ? normalizeCapabilities(row.capabilities)
        : { ...DEFAULT_CAPABILITIES[role] },
      customized: Boolean(row),
      updatedAt: row?.updatedAt.toISOString() ?? null,
    };
  });
}

/** مصفوفة الصلاحيات لشركة — المتحكم الوحيد فقط */
export async function GET(request: Request) {
  try {
    const user = await requireAuth(undefined, { allowInactive: true });
    requirePlatformAdmin(user);
    const requested = new URL(request.url).searchParams.get("tenantId");
    const tenantId = requested ?? user.activeTenantId ?? user.tenantId;
    await assertTenantAccess(user.id, tenantId, true);
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, nameAr: true, name: true, vatNumber: true },
    });
    if (!tenant) throw new Error("TENANT_NOT_FOUND");

    return NextResponse.json({
      tenant,
      definitions: CAPABILITIES.map((item) => ({
        key: item.key satisfies CapabilityKey,
        label: item.label,
        group: item.group,
      })),
      roles: await readMatrix(tenantId),
      note: "المتحكم وحده معفى من المصفوفة؛ التغيير يُطبَّق فوراً على واجهات API.",
    });
  } catch (error) {
    return apiError(error);
  }
}

/** حفظ صلاحيات دور داخل شركة */
export async function PUT(request: Request) {
  try {
    const user = await requireAuth(["ADMIN"], { allowInactive: true });
    requirePlatformAdmin(user);
    const parsed = setSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 422 });
    const { tenantId, role } = parsed.data;
    await assertTenantAccess(user.id, tenantId, true);

    // كل مفتاح معروف يُقرأ صراحةً؛ المفاتيح غير المعروفة تُتجاهل ولا تمنح صلاحية
    const capabilities = normalizeCapabilities(parsed.data.capabilities);

    await prisma.$transaction(async (tx) => {
      await tx.roleCapability.upsert({
        where: { tenantId_role: { tenantId, role: role as UserRole } },
        update: {
          capabilities: capabilities as object,
          updatedById: user.id,
        },
        create: {
          tenantId,
          role: role as UserRole,
          capabilities: capabilities as object,
          updatedById: user.id,
        },
      });
      await logTxEvent(tx, {
        type: "CAPABILITIES_CHANGED_BY_OWNER",
        severity: "warning",
        detail: `تعديل مصفوفة صلاحيات ${role} في الشركة ${tenantId}`,
        source: "api",
        tenantId,
      });
    });

    return NextResponse.json({ tenantId, role, capabilities });
  } catch (error) {
    return apiError(error);
  }
}

/** إعادة دور إلى قيمه الافتراضية */
export async function DELETE(request: Request) {
  try {
    const user = await requireAuth(["ADMIN"], { allowInactive: true });
    requirePlatformAdmin(user);
    const parsed = resetSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 422 });
    const { tenantId, role } = parsed.data;
    await assertTenantAccess(user.id, tenantId, true);

    await prisma.$transaction(async (tx) => {
      await tx.roleCapability.deleteMany({ where: { tenantId, role: role as UserRole } });
      await logTxEvent(tx, {
        type: "CAPABILITIES_RESET_BY_OWNER",
        severity: "warning",
        detail: `إعادة صلاحيات ${role} للافتراض في الشركة ${tenantId}`,
        source: "api",
        tenantId,
      });
    });
    return NextResponse.json({
      tenantId,
      role,
      capabilities: DEFAULT_CAPABILITIES[role as UserRole],
    });
  } catch (error) {
    return apiError(error);
  }
}
