import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

/** الحقول التي تعرّف التسجيل الضريبي للشركة — تُستخدم في الواجهة والفاتورة وCSR */
export const tenantRegistrationSelect = {
  id: true,
  name: true,
  nameAr: true,
  vatNumber: true,
  crNumber: true,
  address: true,
  city: true,
  region: true,
  country: true,
  phone: true,
  email: true,
  currency: true,
  vatRate: true,
  status: true,
  zatcaEnvironment: true,
  vatRegistrationDate: true,
  subscription: {
    select: { status: true, expiresAt: true, plan: true },
  },
} satisfies Prisma.TenantSelect;

export type TenantRegistration = {
  id: string;
  name: string;
  nameAr: string | null;
  vatNumber: string;
  crNumber: string | null;
  address: string;
  city: string | null;
  region: string | null;
  country: string;
  phone: string | null;
  email: string | null;
  currency: string;
  vatRate: Prisma.Decimal;
  status: string;
  zatcaEnvironment: string;
  vatRegistrationDate: Date | null;
  subscription: { status: string; expiresAt: Date | null; plan: string } | null;
};

/**
 * يتحقق أن المستخدم عضو في الشركة المطلوبة.
 * الشركة الأساسية للمستخدم مسموحة دائماً (توافقاً مع البيانات القديمة).
 */
export async function assertTenantAccess(
  userId: string,
  tenantId: string,
  isPlatformAdmin = false,
): Promise<void> {
  if (isPlatformAdmin) return;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { tenantId: true },
  });
  if (user?.tenantId === tenantId) return;

  const membership = await prisma.userTenant.findUnique({
    where: { userId_tenantId: { userId, tenantId } },
    select: { isActive: true },
  });
  if (!membership?.isActive) throw new Error("TENANT_ACCESS_DENIED");
}

/** الشركات التي يستطيع المستخدم العمل عليها — المتحكم الوحيد يرى كل الشركات */
export function memberTenants(userId: string, isPlatformAdmin = false) {
  return prisma.tenant.findMany({
    where: {
      ...(isPlatformAdmin
        ? {}
        : {
            OR: [
              { users: { some: { id: userId } } },
              { members: { some: { userId, isActive: true } } },
            ],
          }),
      status: { not: "SUSPENDED" },
    },
    select: tenantRegistrationSelect,
    orderBy: [{ nameAr: "asc" }, { name: "asc" }],
  });
}
