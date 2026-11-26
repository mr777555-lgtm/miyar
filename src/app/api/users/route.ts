import { randomBytes } from "node:crypto";
import type { UserRole } from "@prisma/client";
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireAuth, requirePlatformAdmin } from "@/lib/rbac";
import { paginationMeta, parsePaging } from "@/lib/pagination";
import { logTxAudit } from "@/lib/security/audit-log";
import { logTxEvent, requestContext } from "@/lib/security/audit";
import { USER_ROLES } from "@/lib/roles";

const roles = USER_ROLES;

const createSchema = z.object({
  tenantId: z.string().uuid(),
  name: z.string().trim().min(2),
  email: z.string().trim().email(),
  role: z.enum(roles),
  password: z.string().min(8).max(200).optional(),
});

const updateSchema = z.object({
  id: z.string().uuid(),
  role: z.enum(roles).optional(),
  isActive: z.boolean().optional(),
  tenantId: z.string().uuid().optional(),
});

/** قائمة المستخدمين — المتحكم الوحيد فقط */
export async function GET(request: Request) {
  try {
    const user = await requireAuth(undefined, { allowInactive: true });
    requirePlatformAdmin(user);
    const params = new URL(request.url).searchParams;
    const paging = parsePaging(params, 200, 500);
    const rawTenantId = params.get("tenantId");
    if (rawTenantId && !z.string().uuid().safeParse(rawTenantId).success) {
      return NextResponse.json({ error: "معرّف الشركة غير صالح" }, { status: 422 });
    }
    const where = rawTenantId ? { tenantId: rawTenantId } : {};
    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: [{ tenantId: "asc" }, { role: "asc" }, { email: "asc" }],
        take: paging.take,
        skip: paging.skip,
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          isActive: true,
          isPlatformAdmin: true,
          lastLoginAt: true,
          tenant: { select: { id: true, nameAr: true, name: true, vatNumber: true } },
        },
      }),
      prisma.user.count({ where }),
    ]);
    return NextResponse.json({ users, pagination: paginationMeta(total, paging) });
  } catch (error) {
    return apiError(error);
  }
}

/** إنشاء مستخدم داخل شركة — كلمة المرور تُعرض مرة واحدة فقط */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(["ADMIN"], { allowInactive: true });
    requirePlatformAdmin(user);
    const parsed = createSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 422 });
    const input = parsed.data;

    const tenant = await prisma.tenant.findUnique({
      where: { id: input.tenantId },
      select: { id: true },
    });
    if (!tenant) throw new Error("TENANT_NOT_FOUND");
    if (await prisma.user.findUnique({ where: { email: input.email }, select: { id: true } })) {
      throw new Error("EMAIL_DUPLICATE");
    }
    const branch = await prisma.branch.findFirst({
      where: { tenantId: tenant.id },
      orderBy: { code: "asc" },
      select: { id: true },
    });
    const password = input.password ?? randomBytes(18).toString("base64url");
    const passwordHash = await bcrypt.hash(password, 12);
    const auditCtx = await requestContext();

    const created = await prisma.$transaction(async (tx) => {
      const record = await tx.user.create({
        data: {
          tenantId: tenant.id,
          branchId: branch?.id ?? null,
          name: input.name,
          email: input.email,
          role: input.role as UserRole,
          passwordHash,
          isActive: true,
        },
        select: { id: true, name: true, email: true, role: true },
      });
      await tx.userTenant.upsert({
        where: { userId_tenantId: { userId: record.id, tenantId: tenant.id } },
        update: { isActive: true },
        create: { userId: record.id, tenantId: tenant.id, isActive: true },
      });
      await logTxEvent(tx, {
        type: "USER_CREATED_BY_OWNER",
        severity: "warning",
        detail: `مستخدم جديد ${record.email} بالدور ${record.role}`,
        source: "api",
        tenantId: tenant.id,
      });
      await logTxAudit(tx, {
        tenantId: tenant.id,
        userId: user.id,
        action: "USER_CREATED",
        entity: "User",
        entityId: record.id,
        changes: { email: record.email, role: record.role },
        ip: auditCtx.ip,
        userAgent: auditCtx.userAgent,
      });
      return record;
    });

    return NextResponse.json({ user: created, password }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}

/** تغيير الدور أو الحالة — لا يمكن لمس علم المتحكم الوحيد */
export async function PATCH(request: Request) {
  try {
    const user = await requireAuth(["ADMIN"], { allowInactive: true });
    requirePlatformAdmin(user);
    const parsed = updateSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 422 });
    const { id, role, isActive, tenantId } = parsed.data;

    const target = await prisma.user.findUnique({
      where: { id },
      select: { id: true, isPlatformAdmin: true, tenantId: true },
    });
    if (!target) throw new Error("USER_NOT_FOUND");
    if (target.isPlatformAdmin) throw new Error("CANNOT_CHANGE_PLATFORM_ADMIN");
    if (tenantId && !(await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } }))) {
      throw new Error("TENANT_NOT_FOUND");
    }

    const auditCtx = await requestContext();
    const updated = await prisma.$transaction(async (tx) => {
      const record = await tx.user.update({
        where: { id },
        data: { ...(role ? { role: role as UserRole } : {}), ...(isActive !== undefined ? { isActive } : {}), ...(tenantId ? { tenantId } : {}) },
        select: { id: true, name: true, email: true, role: true, isActive: true, tenantId: true },
      });
      if (tenantId && tenantId !== target.tenantId) {
        const branch = await tx.branch.findFirst({
          where: { tenantId },
          orderBy: { code: "asc" },
          select: { id: true },
        });
        await tx.userTenant.upsert({
          where: { userId_tenantId: { userId: id, tenantId } },
          update: { isActive: true },
          create: { userId: id, tenantId, isActive: true },
        });
        await tx.user.update({ where: { id }, data: { branchId: branch?.id ?? null } });
      }
      await logTxEvent(tx, {
        type: "USER_PERMISSIONS_CHANGED_BY_OWNER",
        severity: "warning",
        detail: `تغيير صلاحيات ${record.email}: ${role ?? "دون تغيير"}`,
        source: "api",
        tenantId: record.tenantId,
      });
      await logTxAudit(tx, {
        tenantId: record.tenantId,
        userId: user.id,
        action: role ? "USER_ROLE_CHANGED" : "USER_STATUS_CHANGED",
        entity: "User",
        entityId: record.id,
        changes: { role: record.role, isActive: record.isActive },
        ip: auditCtx.ip,
        userAgent: auditCtx.userAgent,
      });
      return record;
    });
    return NextResponse.json({ user: updated });
  } catch (error) {
    return apiError(error);
  }
}
