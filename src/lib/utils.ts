import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** تقريب آمن لرقمين بعد الفاصلة مع تجنّب أخطاء الفاصلة العائمة */
export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatCurrency(value: number | string, currency = "SAR"): string {
  const n = typeof value === "string" ? Number(value) : value;
  // لغة عربية مع أرقام لاتينية (0-9) ورمز ر.س. — لا أرقام هندية ١٢٣
  return new Intl.NumberFormat("ar-SA-u-nu-latn", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
  }).format(n);
}

export function formatDateAr(value: Date | string): string {
  return new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));
}
