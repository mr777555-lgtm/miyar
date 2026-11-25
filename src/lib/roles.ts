import type { UserRole } from "@prisma/client";

/** كل الأدوار المعتمدة — مصدر واحد لقوائم API وواجهة المستخدم والاختبارات. */
export const USER_ROLES = [
  "ADMIN",
  "EXECUTIVE_MANAGER",
  "BRANCH_MANAGER",
  "SALES_MANAGER",
  "SALES_SUPERVISOR",
  "ACCOUNTANT",
  "FINANCE_MANAGER",
  "OPERATIONS_MANAGER",
  "PURCHASING_MANAGER",
  "WAREHOUSE_MANAGER",
  "QUALITY_MANAGER",
  "AUDITOR",
  "ENGINEER",
  "IT_ADMIN",
  "HR_MANAGER",
  "CONSULTANT",
  "SALES_REP",
  "SALESPERSON",
  "CASHIER",
  "STORE_KEEPER",
  "CUSTOMER_SERVICE",
  "RECEPTIONIST",
  "DELIVERY_PERSON",
  "TECHNICIAN",
  "INTERN",
] as const satisfies readonly UserRole[];

export const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: "مدير الشركة",
  EXECUTIVE_MANAGER: "مدير تنفيذي",
  BRANCH_MANAGER: "مدير فرع",
  SALES_MANAGER: "مدير مبيعات",
  SALES_SUPERVISOR: "مشرف مبيعات",
  ACCOUNTANT: "محاسب",
  FINANCE_MANAGER: "مدير مالي",
  OPERATIONS_MANAGER: "مدير عمليات",
  PURCHASING_MANAGER: "مدير مشتريات",
  WAREHOUSE_MANAGER: "مدير مستودع",
  QUALITY_MANAGER: "مدير جودة",
  AUDITOR: "مراجع داخلي",
  ENGINEER: "مهندس",
  IT_ADMIN: "مسؤول تقنية معلومات",
  HR_MANAGER: "مدير موارد بشرية",
  CONSULTANT: "مستشار",
  SALES_REP: "مندوب مبيعات",
  SALESPERSON: "بائع",
  CASHIER: "أمين صندوق",
  STORE_KEEPER: "أمين مستودع",
  CUSTOMER_SERVICE: "خدمة عملاء",
  RECEPTIONIST: "موظف استقبال",
  DELIVERY_PERSON: "مندوب توصيل",
  TECHNICIAN: "فني",
  INTERN: "متدرب",
};

/**
 * تراتبية الأدوار لبوابات requireAuth القديمة.
 * 1 = تنفيذي/تشغيلي، 2 = إشرافي/إداري، 3 = مدير الشركة فقط.
 * المصفوفة القابلة للتخصيص هي المصدر الفعلي للصلاحية؛ هذه الأرقام تُستخدم فقط
 * لتمرير فحص الدور الأساسي قبل فحص المصفوفة.
 */
export const ROLE_LEVEL: Record<UserRole, number> = {
  CASHIER: 1,
  SALESPERSON: 1,
  SALES_REP: 1,
  CUSTOMER_SERVICE: 1,
  DELIVERY_PERSON: 1,
  RECEPTIONIST: 1,
  STORE_KEEPER: 1,
  TECHNICIAN: 1,
  INTERN: 1,
  ACCOUNTANT: 2,
  SALES_SUPERVISOR: 2,
  SALES_MANAGER: 2,
  EXECUTIVE_MANAGER: 2,
  BRANCH_MANAGER: 2,
  OPERATIONS_MANAGER: 2,
  FINANCE_MANAGER: 2,
  PURCHASING_MANAGER: 2,
  WAREHOUSE_MANAGER: 2,
  QUALITY_MANAGER: 2,
  ENGINEER: 2,
  IT_ADMIN: 2,
  HR_MANAGER: 2,
  CONSULTANT: 2,
  AUDITOR: 2,
  ADMIN: 3,
};

export function roleLabel(role: string): string {
  return ROLE_LABELS[role as UserRole] ?? role;
}
