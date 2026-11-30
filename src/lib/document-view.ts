import type { InvoiceStatus, QuotationStatus, SalesOrderStatus } from "@prisma/client";

/** نبرة اللون الموحّدة لكل شارات الحالات في النظام */
export type StatusTone = "neutral" | "info" | "success" | "warning" | "danger";

export const toneClass: Record<StatusTone, string> = {
  neutral: "bg-ink-100 text-ink-600 ring-ink-200",
  info: "bg-link-50 text-link-800 ring-link-200",
  success: "bg-success-50 text-success-800 ring-success-200",
  warning: "bg-brass-50 text-brass-800 ring-brass-200",
  danger: "bg-danger-50 text-danger-800 ring-danger-200",
};

export const quotationStatusLabel: Record<QuotationStatus, string> = {
  DRAFT: "مسودة",
  SENT: "أُرسل للعميل",
  ACCEPTED: "مقبول",
  REJECTED: "مرفوض",
  EXPIRED: "منتهي",
  CONVERTED: "حوّل لأمر بيع",
  CANCELLED: "ملغي",
};

export const salesOrderStatusLabel: Record<SalesOrderStatus, string> = {
  DRAFT: "مسودة",
  CONFIRMED: "مؤكد · محجوز المخزون",
  PARTIALLY_INVOICED: "فوّرت جزئيًا",
  INVOICED: "مفوّتر بالكامل",
  DELIVERED: "تم التسليم",
  CANCELLED: "ملغي",
};

export const invoiceStatusLabel: Record<InvoiceStatus, string> = {
  DRAFT: "مسودة",
  ISSUED: "مُصدرة",
  REPORTED: "تم الإبلاغ",
  CLEARED: "تم التخليص",
  REJECTED: "مرفوضة",
  CANCELLED: "ملغية",
};

export const statusTone: Record<string, StatusTone> = {
  DRAFT: "neutral",
  SENT: "info",
  ACCEPTED: "success",
  CONVERTED: "success",
  CONFIRMED: "success",
  PARTIALLY_INVOICED: "warning",
  INVOICED: "success",
  DELIVERED: "success",
  ISSUED: "info",
  REPORTED: "info",
  CLEARED: "success",
  REJECTED: "danger",
  EXPIRED: "danger",
  CANCELLED: "danger",
};

export function statusToneOf(status: string): StatusTone {
  return statusTone[status] ?? "neutral";
}

export const paymentLabel: Record<string, string> = {
  CASH: "نقدي",
  CARD: "بطاقة",
  BANK_TRANSFER: "تحويل بنكي",
  APPLE_PAY: "Apple Pay",
  OTHER: "أخرى",
};

export function paymentLabelOf(value?: string | null): string {
  if (!value) return "—";
  return paymentLabel[value] ?? value;
}
