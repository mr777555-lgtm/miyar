import type { UserRole } from "@prisma/client";
import { prisma } from "./prisma";

/**
 * مصفوفة الصلاحيات القابلة للتخصيص.
 * المتحكم الوحيد (isPlatformAdmin) يضبطها لكل شركة/دور، وهو وحده المعفى منها.
 * كل مفتاح هنا مرتبط بنقطة API فعلية — ليس مجرد إخفاء أزرار.
 */
export const CAPABILITIES = [
  { key: "invoices.view", label: "عرض الفواتير", group: "المبيعات والفوترة" },
  { key: "invoices.create", label: "إصدار الفواتير ونقاط البيع", group: "المبيعات والفوترة" },
  { key: "invoices.clearance", label: "تخليص فواتير B2B والإبلاغ عنها", group: "المبيعات والفوترة" },
  { key: "quotations.view", label: "عرض عروض الأسعار", group: "المبيعات والفوترة" },
  { key: "quotations.manage", label: "إنشاء وتعديل عروض الأسعار", group: "المبيعات والفوترة" },
  { key: "salesOrders.view", label: "عرض أوامر البيع", group: "المبيعات والفوترة" },
  { key: "salesOrders.manage", label: "إنشاء وتعديل أوامر البيع", group: "المبيعات والفوترة" },
  { key: "products.view", label: "عرض المنتجات", group: "المنتجات والمخزون" },
  { key: "products.manage", label: "تعديل المنتجات واستيرادها", group: "المنتجات والمخزون" },
  { key: "inventory.view", label: "عرض المخزون", group: "المنتجات والمخزون" },
  { key: "inventory.manage", label: "تعديل المخزون", group: "المنتجات والمخزون" },
  { key: "customers.view", label: "عرض العملاء", group: "العملاء" },
  { key: "customers.manage", label: "إضافة وتعديل العملاء", group: "العملاء" },
  { key: "accounting.view", label: "عرض المحاسبة والقيود والسندات", group: "المحاسبة والتقارير" },
  { key: "accounting.manage", label: "تعديل القيود والسندات وشجرة الحسابات", group: "المحاسبة والتقارير" },
  { key: "reports.view", label: "عرض التقارير والإقرار الضريبي", group: "المحاسبة والتقارير" },
  { key: "compliance.view", label: "مركز الامتثال", group: "الامتثال والنظام" },
  { key: "zatca.manage", label: "تسجيل ZATCA وتوليد CSR", group: "الامتثال والنظام" },
  { key: "settings.manage", label: "إعدادات الشركة والفروع", group: "الامتثال والنظام" },
  { key: "pump.use", label: "مكتب التصميم (تنقل فقط)", group: "الامتثال والنظام" },
] as const;

export type CapabilityKey = (typeof CAPABILITIES)[number]["key"];
export type CapabilityMap = Record<CapabilityKey, boolean>;

export const CAPABILITY_GROUPS = Array.from(
  new Set(CAPABILITIES.map((item) => item.group)),
);

const ALL_KEYS = CAPABILITIES.map((item) => item.key);

function fromKeys(keys: readonly CapabilityKey[]): CapabilityMap {
  const map = {} as CapabilityMap;
  for (const key of ALL_KEYS) map[key] = false;
  for (const key of keys) map[key] = true;
  return map;
}

/** القيم الافتراضية قبل أن يضبط المتحكم المصفوفة بنفسه */
export const DEFAULT_CAPABILITIES: Record<UserRole, CapabilityMap> = {
  ADMIN: fromKeys(ALL_KEYS),
  ACCOUNTANT: fromKeys(
    ALL_KEYS.filter(
      (key) => key !== "settings.manage" && key !== "zatca.manage",
    ),
  ),
  CASHIER: fromKeys([
    "invoices.view",
    "invoices.create",
    "quotations.view",
    "salesOrders.view",
    "products.view",
    "inventory.view",
    "customers.view",
    "customers.manage",
    "pump.use",
  ]),
};

/** أي مفتاح غير معروف أو قيمة غير منطقية تُرفض —_fail closed_ */
export function normalizeCapabilities(input: unknown): CapabilityMap {
  const map = {} as CapabilityMap;
  for (const key of ALL_KEYS) map[key] = false;
  if (input && typeof input === "object" && !Array.isArray(input)) {
    const record = input as Record<string, unknown>;
    for (const key of ALL_KEYS) {
      if (record[key] === true) map[key] = true;
    }
  }
  return map;
}

/** المصفوفة المخصصة إن وُجدت، وإلا الافتراض — لا يُنشأ سجل تلقائياً */
export async function resolveCapabilities(
  tenantId: string,
  role: UserRole,
): Promise<CapabilityMap> {
  const row = await prisma.roleCapability.findUnique({
    where: { tenantId_role: { tenantId, role } },
    select: { capabilities: true },
  });
  return row
    ? normalizeCapabilities(row.capabilities)
    : { ...DEFAULT_CAPABILITIES[role] };
}

export async function hasCapability(
  tenantId: string,
  role: UserRole,
  key: CapabilityKey,
): Promise<boolean> {
  const map = await resolveCapabilities(tenantId, role);
  return map[key] === true;
}
