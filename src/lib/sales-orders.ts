import type { SalesOrderStatus } from "@prisma/client";

/**
 * انتقالات أوامر البيع المسموح بها.
 * عمدًا لا تُدرج PARTIALLY_INVOICED/INVOICED كأهداف يدوية: هاتان الحالتان
 * تُحدَّثان تلقائيًا من مسار إصدار الفاتورة فقط، ولا يجعل المستخدم يقفز إليهما.
 */
export const ALLOWED_ORDER_TRANSITIONS: Readonly<Record<SalesOrderStatus, readonly SalesOrderStatus[]>> = {
  DRAFT: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["CANCELLED"],
  PARTIALLY_INVOICED: [],
  INVOICED: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
};

/** الحالات التي لا تُقبل من الواجهة لأن الفوترة تديرها وحدها */
export const AUTO_ORDER_STATUSES: readonly SalesOrderStatus[] = ["PARTIALLY_INVOICED", "INVOICED"];

export const MANUAL_ORDER_STATUSES: readonly SalesOrderStatus[] = [
  "DRAFT", "CONFIRMED", "DELIVERED", "CANCELLED",
];

export function isManualOrderStatus(value: string): value is SalesOrderStatus {
  return (MANUAL_ORDER_STATUSES as readonly string[]).includes(value);
}

export function canTransition(from: SalesOrderStatus, to: SalesOrderStatus): boolean {
  return (ALLOWED_ORDER_TRANSITIONS[from] ?? []).includes(to);
}

/** الحجز يتغير فقط عند التأكيد (زيادة) أو الإلغاء (نقص) */
export function reservationDelta(from: SalesOrderStatus, to: SalesOrderStatus): -1 | 0 | 1 {
  if (to === "CONFIRMED" && from !== "CONFIRMED") return 1;
  if (to === "CANCELLED" && from === "CONFIRMED") return -1;
  return 0;
}
