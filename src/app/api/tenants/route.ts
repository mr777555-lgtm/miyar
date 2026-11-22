import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireAuth, requirePlatformAdmin } from "@/lib/rbac";
import { assertTenantAccess, memberTenants, tenantRegistrationSelect } from "@/lib/tenants";
import { logRequestEvent, logTxEvent } from "@/lib/security/audit";

/**
 * بيانات التسجيل الضريبي لشركة. الرقم الضريبي فريد على مستوى قاعدة البيانات،
 * والفروع تتشاركه لكن لكل جهاز CSID خاص به (ZATCACertificate).
 */
const registration = z.object({
  name: z.string().trim().min(2),
  nameAr: z.string().trim().min(2).optional().or(z.literal("")),
  vatNumber: z.string().trim().regex(/^\d{15}$/, "الرقم الضريبي يجب أن يكون 15 رقمًا"),
  crNumber: z.string().trim().regex(/^\d{6,20}$/).optional().or(z.literal("")),
  address: z.string().trim().min(10),
  city: z.string().trim().optional().or(z.literal("")),
  region: z.string().trim().optional().or(z.literal("")),
  country: z.string().trim().length(2).default("SA"),
  phone: z.string().trim().optional().or(z.literal("")),
  email: z.string().trim().email().optional().or(z.literal("")),
  currency: z.string().trim().length(3).default("SAR"),
  vatRate: z.coerce.number().min(0).max(1).default(0.15),
  zatcaEnvironment: z.enum(["sandbox", "production"]).default("sandbox"),
  vatRegistrationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
});

/** الحالة لا تُعدَّل عبر هذه الواجهة — التفعيل يتم بعد الدفع فقط */
const updateSchema = registration.partial().extend({ id: z.string().uuid() });

type RegistrationInput = z.infer<typeof registration>;

/** تحويل الحقول النصية الفارغة إلى null وتحويل التاريخ إلى كائن Date */
function toData(input: Partial<RegistrationInput>): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue;
    if (key === "vatRegistrationDate") {
      data[key] = value ? new Date(String(value)) : null;
    } else {
      data[key] = value === "" ? null : value;
    }
  }
  return data;
}

export async function GET() {
  try {
    const user = await requireAuth(undefined, { allowInactive: true });
    const tenants = await memberTenants(user.id, Boolean(user.isPlatformAdmin));
    return NextResponse.json({
      tenants,
      activeTenantId: user.activeTenantId ?? user.tenantId,
      homeTenantId: user.tenantId,
    });
  } catch (error) {
    return apiError(error);
  }
}

/** إنشاء شركة جديدة تسجّلها الضريبي مستقل، مع فرع افتراضي وعضوية للمدير المنشئ */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(["ADMIN"], { allowInactive: true });
    requirePlatformAdmin(user);
    const parsed = registration.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 422 });

    const data = parsed.data;
    if (!/^\d{15}$/.test(data.vatNumber)) throw new Error("INVALID_VAT");
    if (data.crNumber && !/^\d{6,20}$/.test(data.crNumber)) throw new Error("INVALID_CR");
    if (data.address.trim().length < 10) throw new Error("INVALID_ADDRESS");
    if (await prisma.tenant.findUnique({ where: { vatNumber: data.vatNumber }, select: { id: true } })) {
      throw new Error("VAT_DUPLICATE");
    }

    const created = await prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          ...(toData(data) as Prisma.TenantUncheckedCreateInput),
          status: "TRIAL",
        },
        select: tenantRegistrationSelect,
      });
      await tx.userTenant.create({ data: { userId: user.id, tenantId: tenant.id, isActive: true } });
      await tx.branch.create({
        data: {
          tenantId: tenant.id,
          name: tenant.nameAr ?? tenant.name,
          nameAr: tenant.nameAr,
          code: "MAIN",
          address: tenant.address,
        },
      });
      const branch = await tx.branch.findUniqueOrThrow({
        where: { tenantId_code: { tenantId: tenant.id, code: "MAIN" } },
        select: { id: true },
      });
      await tx.iCVCounter.create({ data: { tenantId: tenant.id, branchId: branch.id, lastValue: 0 } });
      // الشركة الجديدة ممنوعة حتى يُنشأ طلب دفع ويُفعَّل من مدير المنصة
      await tx.subscription.create({
        data: { tenantId: tenant.id, status: "PENDING", plan: "LOCAL" },
      });
      await logTxEvent(tx, {
        type: "TENANT_CREATED",
        severity: "warning",
        detail: `شركة جديدة برقم ضريبي ${tenant.vatNumber}`,
        source: "api",
        tenantId: tenant.id,
      });
      return tenant;
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}

/** تعديل بيانات التسجيل الضريبي لشركة يملكها المستخدم */
export async function PATCH(request: Request) {
  try {
    const user = await requireAuth(["ADMIN"], { allowInactive: true });
    requirePlatformAdmin(user);
    const parsed = updateSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 422 });
    const { id, ...fields } = parsed.data;

    await assertTenantAccess(user.id, id, Boolean(user.isPlatformAdmin));
    const existing = await prisma.tenant.findUnique({ where: { id }, select: { vatNumber: true } });
    if (!existing) throw new Error("TENANT_NOT_FOUND");

    if (fields.vatNumber !== undefined) {
      if (!/^\d{15}$/.test(fields.vatNumber)) throw new Error("INVALID_VAT");
      if (fields.vatNumber !== existing.vatNumber) {
        const duplicate = await prisma.tenant.findUnique({
          where: { vatNumber: fields.vatNumber },
          select: { id: true },
        });
        if (duplicate && duplicate.id !== id) throw new Error("VAT_DUPLICATE");
      }
    }
    if (fields.crNumber && !/^\d{6,20}$/.test(fields.crNumber)) throw new Error("INVALID_CR");
    if (fields.address !== undefined && fields.address.trim().length < 10) throw new Error("INVALID_ADDRESS");

    const updated = await prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.update({
        where: { id },
        data: toData(fields) as Prisma.TenantUncheckedUpdateInput,
        select: tenantRegistrationSelect,
      });
      await logTxEvent(tx, {
        type: "TENANT_UPDATED",
        severity: "info",
        detail: `تعديل بيانات التسجيل للشركة ${tenant.vatNumber}`,
        source: "api",
        tenantId: id,
      });
      return tenant;
    });

    return NextResponse.json(updated);
  } catch (error) {
    return apiError(error);
  }
}

/** طلب تبديل الشركة النشطة يُسجَّل لأغراض التدقيق (التنفيذ الفعلي في JWT) */
export async function PUT(request: Request) {
  try {
    const user = await requireAuth(undefined, { allowInactive: true });
    const parsed = z.object({ tenantId: z.string().uuid() }).safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 422 });
    await assertTenantAccess(user.id, parsed.data.tenantId, Boolean(user.isPlatformAdmin));
    const tenant = await prisma.tenant.findUnique({
      where: { id: parsed.data.tenantId },
      select: { status: true },
    });
    if (!tenant) throw new Error("TENANT_NOT_FOUND");
    if (tenant.status === "SUSPENDED") throw new Error("TENANT_SUSPENDED");
    await logRequestEvent({
      type: "TENANT_SWITCH_REQUESTED",
      severity: "info",
      detail: `طلب تبديل الشركة النشطة: ${parsed.data.tenantId}`,
      source: "api",
      tenantId: parsed.data.tenantId,
    });
    return NextResponse.json({ ok: true, tenantId: parsed.data.tenantId });
  } catch (error) {
    return apiError(error);
  }
}
