import type { UserRole } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import {
  CAPABILITIES,
  DEFAULT_CAPABILITIES,
  applyBranchCapabilities,
  normalizeCapabilities,
  resolveCapabilities,
  type CapabilityKey,
} from "@/lib/capabilities";
import { prisma } from "@/lib/prisma";
import { requireAuth, requirePlatformAdmin } from "@/lib/rbac";
import { logTxAudit } from "@/lib/security/audit-log";
import { logTxEvent, requestContext } from "@/lib/security/audit";
import { assertTenantAccess } from "@/lib/tenants";
import { USER_ROLES } from "@/lib/roles";

const roles = USER_ROLES;
const optionalBranchId = z.string().uuid().optional();

const setSchema = z.object({
  tenantId: z.string().uuid(),
  role: z.enum(roles),
  capabilities: z.record(z.string(), z.boolean()),
  branchId: optionalBranchId,
});

const resetSchema = z.object({
  tenantId: z.string().uuid(),
  role: z.enum(roles),
  branchId: optionalBranchId,
});

async function assertBranch(tenantId: string, branchId?: string | null) {
  if (!branchId) return null;
  const branch = await prisma.branch.findFirst({
    where: { id: branchId, tenantId },
    select: { id: true, name: true, nameAr: true, code: true, deviceName: true },
  });
  if (!branch) throw new Error("INVALID_REFERENCE");
  return branch;
}

async function readMatrix(tenantId: string, branchId?: string | null) {
  const [tenantRows, branchRows] = await Promise.all([
    prisma.roleCapability.findMany({
      where: { tenantId },
      select: { role: true, capabilities: true, updatedAt: true },
    }),
    branchId
      ? prisma.branchCapability.findMany({
          where: { tenantId, branchId },
          select: { role: true, capabilities: true, updatedAt: true },
        })
      : Promise.resolve([]),
  ]);

  return Promise.all(roles.map(async (role) => {
    const baseRow = tenantRows.find((item) => item.role === role);
    const scopedRow = branchRows.find((item) => item.role === role);
    const base = baseRow
      ? normalizeCapabilities(baseRow.capabilities)
      : { ...DEFAULT_CAPABILITIES[role] };
    return {
      role,
      // الواجهة تعرض القيمة الفعّالة؛ الحفظ على مستوى الفرع يكتب قيود الفرع.
      capabilities: scopedRow ? applyBranchCapabilities(base, scopedRow.capabilities) : base,
      baseCapabilities: base,
      branchCapabilities: scopedRow ? normalizeCapabilities(scopedRow.capabilities) : null,
      customized: Boolean(branchId ? scopedRow : baseRow),
      updatedAt: (branchId ? scopedRow?.updatedAt : baseRow?.updatedAt)?.toISOString() ?? null,
    };
  }));
}

/** مصفوفة الشركة أو قيود فرع/جهاز EGS — المتحكم الوحيد فقط */
export async function GET(request: Request) {
  try {
    const user = await requireAuth(undefined, { allowInactive: true });
    requirePlatformAdmin(user);
    const params = new URL(request.url).searchParams;
    const tenantId = params.get("tenantId") ?? user.activeTenantId ?? user.tenantId;
    await assertTenantAccess(user.id, tenantId, true);
    const requestedBranchId = params.get("branchId") || null;
    const branch = await assertBranch(tenantId, requestedBranchId);
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, nameAr: true, name: true, vatNumber: true },
    });
    if (!tenant) throw new Error("TENANT_NOT_FOUND");

    const branches = await prisma.branch.findMany({
      where: { tenantId },
      select: { id: true, name: true, nameAr: true, code: true, deviceName: true },
      orderBy: { code: "asc" },
    });

    return NextResponse.json({
      tenant,
      scope: branch ? "branch" : "tenant",
      branch,
      branches,
      definitions: CAPABILITIES.map((item) => ({
        key: item.key satisfies CapabilityKey,
        label: item.label,
        group: item.group,
      })),
      roles: await readMatrix(tenantId, requestedBranchId),
      note: branch
        ? "قيود الفرع تتقاطع مع مصفوفة الشركة: لا يمكنها منح صلاحية لم تمنحها الشركة. المتحكم وحده معفى منها."
        : "المتحكم وحده معفى من المصفوفة؛ التغيير يُطبَّق فوراً على واجهات API.",
    });
  } catch (error) {
    return apiError(error);
  }
}

/** حفظ صلاحيات دور في الشركة أو في فرع/جهاز EGS محدد */
export async function PUT(request: Request) {
  try {
    const user = await requireAuth(["ADMIN"], { allowInactive: true });
    requirePlatformAdmin(user);
    const parsed = setSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 422 });
    const { tenantId, role, branchId } = parsed.data;
    await assertTenantAccess(user.id, tenantId, true);
    await assertBranch(tenantId, branchId);

    // كل مفتاح معروف يُقرأ صراحةً؛ المفاتيح غير المعروفة تُتجاهل ولا تمنح صلاحية
    const capabilities = normalizeCapabilities(parsed.data.capabilities);
    const effective = await resolveCapabilities(tenantId, role as UserRole);
    const auditCtx = await requestContext();

    await prisma.$transaction(async (tx) => {
      if (branchId) {
        await tx.branchCapability.upsert({
          where: { tenantId_branchId_role: { tenantId, branchId, role: role as UserRole } },
          update: { capabilities: capabilities as object, updatedById: user.id },
          create: { tenantId, branchId, role: role as UserRole, capabilities: capabilities as object, updatedById: user.id },
        });
      } else {
        await tx.roleCapability.upsert({
          where: { tenantId_role: { tenantId, role: role as UserRole } },
          update: { capabilities: capabilities as object, updatedById: user.id },
          create: { tenantId, role: role as UserRole, capabilities: capabilities as object, updatedById: user.id },
        });
      }
      await logTxEvent(tx, {
        type: branchId ? "BRANCH_CAPABILITIES_CHANGED_BY_OWNER" : "CAPABILITIES_CHANGED_BY_OWNER",
        severity: "warning",
        detail: branchId
          ? `تعديل قيود صلاحيات ${role} في الفرع ${branchId} بالشركة ${tenantId}`
          : `تعديل مصفوفة صلاحيات ${role} في الشركة ${tenantId}`,
        source: "api",
        tenantId,
      });
      await logTxAudit(tx, {
        tenantId,
        userId: user.id,
        action: branchId ? "BRANCH_CAPABILITIES_CHANGED" : "CAPABILITIES_CHANGED",
        entity: branchId ? "BranchCapability" : "RoleCapability",
        entityId: branchId ?? role,
        changes: { role, branchId: branchId ?? null, capabilities: Object.entries(capabilities).filter(([, enabled]) => enabled).map(([key]) => key) },
        ip: auditCtx.ip,
        userAgent: auditCtx.userAgent,
      });
    });

    return NextResponse.json({
      tenantId,
      role,
      branchId: branchId ?? null,
      capabilities: branchId ? applyBranchCapabilities(effective, capabilities) : capabilities,
    });
  } catch (error) {
    return apiError(error);
  }
}

/** إعادة الدور إلى القيم الافتراضية للشركة أو إلغاء قيود الفرع */
export async function DELETE(request: Request) {
  try {
    const user = await requireAuth(["ADMIN"], { allowInactive: true });
    requirePlatformAdmin(user);
    const parsed = resetSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 422 });
    const { tenantId, role, branchId } = parsed.data;
    await assertTenantAccess(user.id, tenantId, true);
    await assertBranch(tenantId, branchId);
    const auditCtx = await requestContext();

    await prisma.$transaction(async (tx) => {
      if (branchId) {
        await tx.branchCapability.deleteMany({ where: { tenantId, branchId, role: role as UserRole } });
      } else {
        await tx.roleCapability.deleteMany({ where: { tenantId, role: role as UserRole } });
      }
      await logTxEvent(tx, {
        type: branchId ? "BRANCH_CAPABILITIES_RESET_BY_OWNER" : "CAPABILITIES_RESET_BY_OWNER",
        severity: "warning",
        detail: branchId
          ? `إعادة قيود ${role} في الفرع ${branchId} للافتراض`
          : `إعادة صلاحيات ${role} للافتراض في الشركة ${tenantId}`,
        source: "api",
        tenantId,
      });
      await logTxAudit(tx, {
        tenantId,
        userId: user.id,
        action: branchId ? "BRANCH_CAPABILITIES_RESET" : "CAPABILITIES_RESET",
        entity: branchId ? "BranchCapability" : "RoleCapability",
        entityId: branchId ?? role,
        changes: { role, branchId: branchId ?? null },
        ip: auditCtx.ip,
        userAgent: auditCtx.userAgent,
      });
    });
    const fallback = branchId
      ? await resolveCapabilities(tenantId, role as UserRole)
      : DEFAULT_CAPABILITIES[role as UserRole];
    return NextResponse.json({
      tenantId,
      role,
      branchId: branchId ?? null,
      capabilities: fallback,
    });
  } catch (error) {
    return apiError(error);
  }
}
