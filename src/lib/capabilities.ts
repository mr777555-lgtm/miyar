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
  { key: "invoices.recurringApprove", label: "اعتماد قوالب الفواتير المتكررة وطلبات إصدارها", group: "المبيعات والفوترة" },
  { key: "pos.session.close", label: "إقرار وختام جلسة الكاشير", group: "المبيعات والفوترة" },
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
  { key: "purchase.view", label: "عرض الموردين وأوامر الشراء", group: "المشتريات" },
  { key: "purchase.manage", label: "إدارة الموردين واستلام أوامر الشراء", group: "المشتريات" },
  { key: "accounting.view", label: "عرض المحاسبة والقيود والسندات", group: "المحاسبة والتقارير" },
  { key: "accounting.manage", label: "تعديل القيود والسندات وشجرة الحسابات", group: "المحاسبة والتقارير" },
  { key: "accounting.reconcile", label: "استيراد كشوف البنك ومطابقة سنداتها", group: "المحاسبة والتقارير" },
  { key: "reports.view", label: "عرض التقارير والإقرار الضريبي", group: "المحاسبة والتقارير" },
  { key: "compliance.view", label: "مركز الامتثال", group: "الامتثال والنظام" },
  { key: "zatca.manage", label: "تسجيل ZATCA وتوليد CSR", group: "الامتثال والنظام" },
  { key: "settings.manage", label: "إعدادات الشركة والفروع", group: "الامتثال والنظام" },
  { key: "branches.viewAll", label: "عرض بيانات كل الفروع", group: "الامتثال والنظام" },
  { key: "pump.use", label: "مكتب التصميم (تنقل فقط)", group: "الامتثال والنظام" },
  { key: "hr.view", label: "عرض الموارد البشرية", group: "الموارد البشرية" },
  { key: "hr.manage", label: "إدارة الموظفين والحضور ومسير الرواتب", group: "الموارد البشرية" },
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

const BUSINESS_KEYS = ALL_KEYS.filter(
  (key) => key !== "settings.manage" && key !== "zatca.manage" && key !== "hr.view" && key !== "hr.manage",
);

/** القيم الافتراضية قبل أن يضبط المتحكم المصفوفة بنفسه */
export const DEFAULT_CAPABILITIES: Record<UserRole, CapabilityMap> = {
  ADMIN: fromKeys(ALL_KEYS),
  EXECUTIVE_MANAGER: fromKeys([...BUSINESS_KEYS, "hr.view", "hr.manage"]),
  BRANCH_MANAGER: fromKeys([
    "invoices.view", "invoices.create", "invoices.recurringApprove", "pos.session.close", "quotations.view", "quotations.manage",
    "salesOrders.view", "salesOrders.manage", "products.view", "products.manage",
    "inventory.view", "inventory.manage", "customers.view", "customers.manage",
    "accounting.view", "reports.view", "compliance.view", "pump.use",
  ]),
  SALES_MANAGER: fromKeys([
    "invoices.view", "invoices.create", "pos.session.close", "quotations.view", "quotations.manage",
    "salesOrders.view", "salesOrders.manage", "products.view", "products.manage",
    "inventory.view", "inventory.manage", "customers.view", "customers.manage",
    "reports.view", "pump.use",
  ]),
  SALES_SUPERVISOR: fromKeys([
    "invoices.view", "invoices.create", "pos.session.close", "quotations.view", "quotations.manage",
    "salesOrders.view", "salesOrders.manage", "products.view", "inventory.view",
    "customers.view", "customers.manage", "reports.view", "pump.use",
  ]),
  ACCOUNTANT: fromKeys([...BUSINESS_KEYS, "hr.view"]),
  FINANCE_MANAGER: fromKeys([
    "invoices.view", "invoices.recurringApprove", "quotations.view", "salesOrders.view", "customers.view",
    "accounting.view", "accounting.manage", "accounting.reconcile", "reports.view", "compliance.view",
    "branches.viewAll",
  ]),
  OPERATIONS_MANAGER: fromKeys([
    "invoices.view", "invoices.create", "invoices.recurringApprove", "pos.session.close", "quotations.view", "quotations.manage",
    "salesOrders.view", "salesOrders.manage", "products.view", "products.manage",
    "inventory.view", "inventory.manage", "customers.view", "customers.manage",
    "accounting.view", "reports.view", "compliance.view", "pump.use", "branches.viewAll",
  ]),
  PURCHASING_MANAGER: fromKeys([
    "invoices.view", "salesOrders.view", "products.view", "products.manage",
    "inventory.view", "inventory.manage", "purchase.view", "purchase.manage",
    "reports.view", "pump.use", "branches.viewAll",
  ]),
  WAREHOUSE_MANAGER: fromKeys([
    "invoices.view", "salesOrders.view", "products.view", "products.manage",
    "inventory.view", "inventory.manage", "purchase.view", "purchase.manage",
    "reports.view", "pump.use", "branches.viewAll",
  ]),
  QUALITY_MANAGER: fromKeys([
    "salesOrders.view", "products.view", "inventory.view", "reports.view", "pump.use",
  ]),
  AUDITOR: fromKeys([
    "invoices.view", "quotations.view", "salesOrders.view", "products.view",
    "inventory.view", "customers.view", "purchase.view", "accounting.view", "reports.view",
    "compliance.view", "branches.viewAll",
  ]),
  ENGINEER: fromKeys([
    "quotations.view", "salesOrders.view", "products.view", "inventory.view",
    "reports.view", "pump.use",
  ]),
  IT_ADMIN: fromKeys(["products.view", "reports.view", "compliance.view", "pump.use"]),
  HR_MANAGER: fromKeys(["reports.view", "compliance.view", "hr.view", "hr.manage"]),
  CONSULTANT: fromKeys([
    "quotations.view", "salesOrders.view", "products.view", "reports.view", "pump.use",
  ]),
  SALES_REP: fromKeys([
    "invoices.view", "quotations.view", "quotations.manage",
    "salesOrders.view", "salesOrders.manage", "products.view", "inventory.view",
    "customers.view", "customers.manage", "pump.use",
  ]),
  SALESPERSON: fromKeys([
    "invoices.view", "invoices.create", "pos.session.close", "quotations.view", "quotations.manage",
    "salesOrders.view", "salesOrders.manage", "products.view", "inventory.view",
    "customers.view", "customers.manage", "pump.use",
  ]),
  CASHIER: fromKeys([
    "invoices.view", "invoices.create", "pos.session.close", "quotations.view", "salesOrders.view",
    "products.view", "inventory.view", "customers.view", "customers.manage", "pump.use",
  ]),
  STORE_KEEPER: fromKeys([
    "salesOrders.view", "products.view", "inventory.view", "inventory.manage",
    "purchase.view", "purchase.manage",
  ]),
  CUSTOMER_SERVICE: fromKeys([
    "invoices.view", "quotations.view", "salesOrders.view",
    "customers.view", "customers.manage", "products.view",
  ]),
  RECEPTIONIST: fromKeys([
    "quotations.view", "salesOrders.view", "customers.view", "customers.manage", "products.view",
  ]),
  DELIVERY_PERSON: fromKeys(["invoices.view", "salesOrders.view", "customers.view"]),
  TECHNICIAN: fromKeys(["salesOrders.view", "products.view", "inventory.view", "pump.use"]),
  INTERN: fromKeys(["customers.view", "products.view", "pump.use"]),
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

/**
 * تقاطع صارم: قيود الفرع لا يمكنها منح صلاحية لم تمنحها مصفوفة الشركة.
 * أي مفتاح غير معروف أو قيمة غير منطقية تُرفض (fail closed).
 */
export function applyBranchCapabilities(
  base: CapabilityMap,
  branchInput: unknown,
): CapabilityMap {
  const branch = normalizeCapabilities(branchInput);
  const effective = {} as CapabilityMap;
  for (const key of ALL_KEYS) effective[key] = base[key] === true && branch[key] === true;
  return effective;
}

/** المصفوفة المخصصة إن وُجدت، وإلا الافتراض — لا يُنشأ سجل تلقائياً */
export async function resolveCapabilities(
  tenantId: string,
  role: UserRole,
  branchId?: string | null,
): Promise<CapabilityMap> {
  const row = await prisma.roleCapability.findUnique({
    where: { tenantId_role: { tenantId, role } },
    select: { capabilities: true },
  });
  const base = row
    ? normalizeCapabilities(row.capabilities)
    : { ...DEFAULT_CAPABILITIES[role] };
  if (!branchId) return base;

  const scoped = await prisma.branchCapability.findUnique({
    where: { tenantId_branchId_role: { tenantId, branchId, role } },
    select: { capabilities: true },
  });
  return scoped ? applyBranchCapabilities(base, scoped.capabilities) : base;
}

export async function hasCapability(
  tenantId: string,
  role: UserRole,
  key: CapabilityKey,
  branchId?: string | null,
): Promise<boolean> {
  const map = await resolveCapabilities(tenantId, role, branchId);
  return map[key] === true;
}
