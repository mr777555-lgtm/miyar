import type { UserRole } from "@prisma/client";
import { headers } from "next/headers";
import { getServerSession } from "next-auth";
import { authOptions } from "./auth";
import { hasCapability, type CapabilityKey } from "./capabilities";
import { ROLE_LEVEL } from "./roles";
import { prisma } from "./prisma";
import { logRequestEvent } from "./security/audit";
import { clientIp, ipAllowed } from "./security/edge";

export function hasRole(current: UserRole, required: UserRole | UserRole[]): boolean {
  const roles = Array.isArray(required) ? required : [required];
  return roles.some((role) => ROLE_LEVEL[current] >= ROLE_LEVEL[role]);
}

export type SessionUser = {
  id: string;
  role: UserRole;
  /** الشركة الأساسية — تُستخدم كملجأ عند غياب الشركة النشطة */
  tenantId: string;
  /** الشركة النشطة في هذه الجلسة — هي التي تُطبَّق فعلياً على طلبات API */
  activeTenantId?: string;
  branchId: string | null;
  /** المتحكم الوحيد في المنصة — يُمنح في الـ seed فقط ولا يُغيَّر عبر API */
  isPlatformAdmin?: boolean;
  name?: string | null;
  email?: string | null;
};

/** خيارات تسمح بالعمل أثناء عدم تفعيل الشركة، وتفرض صلاحية محددة من المصفوفة */
export type AuthOptions = { allowInactive?: boolean; capability?: CapabilityKey };

export function requirePlatformAdmin(user: SessionUser): void {
  if (!user.isPlatformAdmin) throw new Error("PLATFORM_ADMIN_ONLY");
}

/**
 * قواعد IP المخزنة في DB — تُطبَّق بعد معرفة الشركة النشطة حتى لا تتجاوز قاعدة
 * خاصة بشركة واحدة بقية الشركات. القواعد التي بلا tenantId عامة للمنصة.
 */
async function enforceIpRules(tenantId: string): Promise<void> {
  try {
    const h = await headers();
    const ip = clientIp(h);
    // بلا عنوان موثوق (النشر المباشر) لا يمكن تطبيق قواعد IP؛ نفشل مغلقاً بعدم الثقة بالترويسة.
    if (ip === "unknown") return;
    const rules = await prisma.firewallRule.findMany({
      where: {
        enabled: true,
        kind: { in: ["IP_BLOCK", "IP_ALLOW"] },
        OR: [{ tenantId }, { tenantId: null }],
      },
      select: { kind: true, value: true },
    });
    const blocks = rules.filter((rule) => rule.kind === "IP_BLOCK").map((rule) => rule.value);
    const allows = rules.filter((rule) => rule.kind === "IP_ALLOW").map((rule) => rule.value);
    if (!ipAllowed(ip, allows, [], blocks)) {
      await logRequestEvent(
        {
          type: "IP_BLOCKED",
          severity: "critical",
          detail: `عنوان محظور أو غير مسموح بقاعدة ديناميكية: ${ip}`,
          source: "api",
          tenantId,
        },
        { required: true },
      );
      throw new Error("IP_BLOCKED");
    }
  } catch (error) {
    if (error instanceof Error && error.message === "IP_BLOCKED") throw error;
    if (error instanceof Error && error.message === "AUDIT_LOG_FAILED") throw error;
    /* غياب سياق الطلب أثناء البناء لا يمنع الوصول */
  }
}

/** يتحقق من الجلسة والصلاحية، ويرمي استثناءً يمكن ترجمته إلى 401/403 */
export async function requireAuth(
  required?: UserRole | UserRole[],
  options: AuthOptions = {},
): Promise<SessionUser> {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    await logRequestEvent({ type: "UNAUTHORIZED", severity: "info", detail: "طلب بدون جلسة", source: "api" });
    throw new Error("UNAUTHORIZED");
  }
  const user = session.user as SessionUser;

  // الرمز وحده غير كافٍ: نتحقق من الحالة والدور والمؤسسة/الفرع من قاعدة البيانات
  const fresh = await prisma.user.findUnique({
    where: { id: user.id },
    select: { isActive: true, role: true, tenantId: true, branchId: true, isPlatformAdmin: true },
  });
  if (!fresh?.isActive) {
    await logRequestEvent({
      type: "UNAUTHORIZED",
      severity: "warning",
      detail: `حساب غير نشط أو محذوف: ${user.id}`,
      source: "api",
      tenantId: user.tenantId,
    });
    throw new Error("UNAUTHORIZED");
  }
  if (fresh.role !== user.role) {
    await logRequestEvent({
      type: "FORBIDDEN",
      severity: "warning",
      detail: `تغيّرت صلاحية المستخدم ${user.id} بعد إصدار الرمز`,
      source: "api",
      tenantId: user.tenantId,
    });
    throw new Error("FORBIDDEN");
  }

  // الشركة النشطة تُقرأ من الجلسة، ثم يُعاد التحقق من العضوية هنا حتى لو كان الرمز قديماً
  const activeTenantId = user.activeTenantId ?? user.tenantId ?? fresh.tenantId;
  const tenant = await prisma.tenant.findUnique({
    where: { id: activeTenantId },
    select: { status: true },
  });
  let member = activeTenantId === fresh.tenantId || fresh.isPlatformAdmin;
  if (!member) {
    const membership = await prisma.userTenant.findUnique({
      where: { userId_tenantId: { userId: user.id, tenantId: activeTenantId } },
      select: { isActive: true },
    });
    member = Boolean(membership?.isActive);
  }
  if (!tenant || tenant.status === "SUSPENDED" || !member) {
    await logRequestEvent({
      type: "FORBIDDEN",
      severity: "warning",
      detail: `محاولة عمل خارج شركة مُخوَّل بها: ${user.id}`,
      source: "api",
      tenantId: user.tenantId,
    }, { required: true });
    throw new Error("FORBIDDEN");
  }

  await enforceIpRules(activeTenantId);

  // الفرع يجب أن يتبع الشركة النشطة — لا نثق بفرع الشركة الأساسية عند التبديل
  let branchId = user.branchId;
  if (!branchId || !(await prisma.branch.count({ where: { id: branchId, tenantId: activeTenantId } }))) {
    const first = await prisma.branch.findFirst({
      where: { tenantId: activeTenantId },
      orderBy: { code: "asc" },
      select: { id: true },
    });
    branchId = first?.id ?? null;
  }

  const current: SessionUser = {
    ...user,
    role: fresh.role,
    tenantId: activeTenantId,
    activeTenantId,
    branchId,
    isPlatformAdmin: fresh.isPlatformAdmin,
  };

  // الشركة غير المفعّلة ممنوعة من كل شيء عدا مسارات الاشتراك/التبديل صراحةً
  if (!options.allowInactive) {
    const subscription = await prisma.subscription.findUnique({
      where: { tenantId: activeTenantId },
      select: { status: true, expiresAt: true },
    });
    const usable =
      subscription?.status === "ACTIVE" &&
      (!subscription.expiresAt || subscription.expiresAt.getTime() > Date.now());
    if (!usable) {
      await logRequestEvent({
        type: "SUBSCRIPTION_BLOCKED",
        severity: "warning",
        detail: `محاولة استخدام شركة غير مفعّلة: ${activeTenantId}`,
        source: "api",
        tenantId: activeTenantId,
      });
      throw new Error("SUBSCRIPTION_INACTIVE");
    }
  }

  if (required && !hasRole(current.role, required)) {
    await logRequestEvent({
      type: "FORBIDDEN",
      severity: "warning",
      detail: `المستخدم ${user.id} حاول الوصول بصلاحية ${current.role} بينما المطلوب ${String(required)}`,
      source: "api",
      tenantId: user.tenantId,
    });
    throw new Error("FORBIDDEN");
  }

  // مصفوفة المتحكم: تُفرض على كل مستخدم عدا المتحكم نفسه (حتى لا يُقفل نفسه)
  if (options.capability && !current.isPlatformAdmin) {
    const allowed = await hasCapability(
      current.tenantId,
      current.role,
      options.capability,
      current.branchId,
    );
    if (!allowed) {
      await logRequestEvent({
        type: "CAPABILITY_DENIED",
        severity: "warning",
        detail: `الصلاحية ${options.capability} ممنوعة للدور ${current.role} في الشركة ${current.tenantId}${current.branchId ? `/الفرع ${current.branchId}` : ""}`,
        source: "api",
        tenantId: current.tenantId,
      });
      throw new Error("CAPABILITY_DENIED");
    }
  }
  return current;
}
