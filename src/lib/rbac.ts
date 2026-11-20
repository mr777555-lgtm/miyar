import type { UserRole } from "@prisma/client";
import { headers } from "next/headers";
import { getServerSession } from "next-auth";
import { authOptions } from "./auth";
import { prisma } from "./prisma";
import { logRequestEvent, requestContext } from "./security/audit";
import { clientIp, ipAllowed } from "./security/edge";

const LEVEL: Record<UserRole, number> = {
  CASHIER: 1,
  ACCOUNTANT: 2,
  ADMIN: 3,
};

export function hasRole(current: UserRole, required: UserRole | UserRole[]): boolean {
  const roles = Array.isArray(required) ? required : [required];
  return roles.some((role) => LEVEL[current] >= LEVEL[role]);
}

export type SessionUser = {
  id: string;
  role: UserRole;
  tenantId: string;
  branchId: string | null;
  name?: string | null;
  email?: string | null;
};

/** قواعد الحظر المخزنة في قاعدة البيانات — تكمل فحص الـ Edge (الذي لا يصل إلى DB) */
async function enforceIpRules(): Promise<void> {
  try {
    const h = await headers();
    const ip = clientIp(h);
    if (ip === "unknown") return;
    const blocks = await prisma.firewallRule.findMany({
      where: { enabled: true, kind: "IP_BLOCK" },
      select: { value: true },
    });
    if (blocks.length === 0) return;
    if (ip !== "unknown" && blocks.length && !ipAllowed(ip, [], [], blocks.map((b) => b.value))) {
      await logRequestEvent({
        type: "IP_BLOCKED",
        severity: "critical",
        detail: `عنوان محظور بقاعدة ديناميكية: ${ip}`,
        source: "api",
      });
      throw new Error("IP_BLOCKED");
    }
  } catch (error) {
    if (error instanceof Error && error.message === "IP_BLOCKED") throw error;
    /* غياب سياق الطلب أثناء البناء لا يمنع الوصول */
  }
}

/** يتحقق من الجلسة والصلاحية، ويرمي استثناءً يمكن ترجمته إلى 401/403 */
export async function requireAuth(required?: UserRole | UserRole[]): Promise<SessionUser> {
  await enforceIpRules();

  const session = await getServerSession(authOptions);
  if (!session?.user) {
    await logRequestEvent({ type: "UNAUTHORIZED", severity: "info", detail: "طلب بدون جلسة", source: "api" });
    throw new Error("UNAUTHORIZED");
  }
  const user = session.user as SessionUser;

  // الرمز وحده غير كافٍ: نتحقق من الحالة والدور والمؤسسة/الفرع من قاعدة البيانات
  const fresh = await prisma.user.findUnique({
    where: { id: user.id },
    select: { isActive: true, role: true, tenantId: true, branchId: true },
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
  if (
    fresh.role !== user.role ||
    fresh.tenantId !== user.tenantId ||
    fresh.branchId !== user.branchId
  ) {
    await logRequestEvent({
      type: "FORBIDDEN",
      severity: "warning",
      detail: `تغيّرت صلاحيات المستخدم ${user.id} بعد إصدار الرمز`,
      source: "api",
      tenantId: user.tenantId,
    });
    throw new Error("FORBIDDEN");
  }

  const current: SessionUser = {
    ...user,
    role: fresh.role,
    tenantId: fresh.tenantId,
    branchId: fresh.branchId,
  };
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
  return current;
}
