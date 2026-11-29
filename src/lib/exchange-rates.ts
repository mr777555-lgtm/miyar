import type { Prisma } from "@prisma/client";
import { HttpError } from "./errors";
import { round2 } from "./utils";

/**
 * عملة الأساس هي الريال دائماً. لا يوجد مصدر FX خارجي ولا سعر تلقائي:
 * أي عملة أخرى تحتاج سعراً مُثبَّتاً أدخله المتحكم صراحةً بمصدر وتاريخ نفاذ.
 */
export const BASE_CURRENCY = "SAR";

export const EXCHANGE_RATE_LIMITS = {
  minRate: 0.000001,
  maxRate: 1_000_000,
  maxSource: 120,
} as const;

type RateRow = {
  currency: string;
  rateToSar: unknown;
  effectiveDate: Date | string;
  source: string;
  isActive?: boolean;
};

export type ResolvedCurrency = {
  /** رمز العملة المخزّن والمعروض (ثلاثة أحرف لاتينية كبيرة) */
  currency: string;
  isForeign: boolean;
  /** الريالات لكل وحدة؛ SAR = 1 */
  rateToSar: number;
  /** تاريخ نفاذ السعر المُثبَّت؛ null لعملة الأساس */
  effectiveDate: string | null;
  /** مصدر التثبيت الذي أدخله المستخدم؛ null لعملة الأساس */
  source: string | null;
};

/** تاريخ تقويمي صالح بصيغة YYYY-MM-DD دون الاعتماد على تحويل المنطقة الزمنية. */
export function isDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function dateKeyOf(value: Date | string): string {
  return typeof value === "string" ? value : value.toISOString().slice(0, 10);
}

export function normalizeCurrency(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : null;
}

/** يختار أحدث سعر مُثبَّت ساري بتاريخ المستند؛ لا يقبل سعراً من العميل. */
export function resolveFixedRate(
  rows: readonly RateRow[],
  currency: unknown,
  onDate: string,
): ResolvedCurrency {
  const code = normalizeCurrency(currency);
  if (!code) throw new HttpError(422, "رمز العملة غير صالح", "CURRENCY_INVALID");
  if (!isDateKey(onDate)) throw new HttpError(422, "تاريخ السعر غير صالح", "EXCHANGE_RATE_DATE_INVALID");
  if (code === BASE_CURRENCY) {
    return { currency: code, isForeign: false, rateToSar: 1, effectiveDate: null, source: null };
  }

  const candidates = rows
    .filter((row) => normalizeCurrency(row.currency) === code && row.isActive !== false)
    .filter((row) => isDateKey(dateKeyOf(row.effectiveDate)) && dateKeyOf(row.effectiveDate) <= onDate)
    .sort((a, b) => dateKeyOf(b.effectiveDate).localeCompare(dateKeyOf(a.effectiveDate)));
  if (!candidates.length) {
    throw new HttpError(422, "لا يوجد سعر مُثبَّت لهذه العملة في تاريخ المستند", "EXCHANGE_RATE_NOT_CONFIGURED");
  }
  const chosen = candidates[0];
  const rate = Number(chosen.rateToSar);
  if (
    !Number.isFinite(rate) ||
    rate < EXCHANGE_RATE_LIMITS.minRate ||
    rate > EXCHANGE_RATE_LIMITS.maxRate ||
    !chosen.source?.trim()
  ) {
    throw new HttpError(422, "السعر المُثبَّت للعملة غير صالح", "EXCHANGE_RATE_INVALID");
  }
  return {
    currency: code,
    isForeign: true,
    rateToSar: rate,
    effectiveDate: dateKeyOf(chosen.effectiveDate),
    source: chosen.source.trim(),
  };
}

/** التحويل الوحيد المسموح: ضرب صريح في سعر مُثبَّت مع تقريب لفاصلتين. */
export function convertToSar(amount: number, rate: number): number {
  if (!Number.isFinite(amount) || !Number.isFinite(rate) || rate <= 0) {
    throw new HttpError(422, "المبلغ أو معامل التحويل غير صالح", "FX_AMOUNT_INVALID");
  }
  return round2(amount * rate);
}

/** قراءة السعر داخل معاملة المستند حتى لا يتغير بين التحقق والحفظ. */
export async function resolveDocumentCurrency(
  tx: Prisma.TransactionClient,
  tenantId: string,
  input: string | null | undefined,
  onDate: string,
): Promise<ResolvedCurrency> {
  const code = typeof input === "string" && input.trim() ? input : BASE_CURRENCY;
  const normalized = normalizeCurrency(code);
  if (!normalized) throw new HttpError(422, "رمز العملة غير صالح", "CURRENCY_INVALID");
  if (!isDateKey(onDate)) throw new HttpError(422, "تاريخ السعر غير صالح", "EXCHANGE_RATE_DATE_INVALID");
  if (normalized === BASE_CURRENCY) return resolveFixedRate([], normalized, onDate);
  const rows = await tx.exchangeRate.findMany({
    where: { tenantId, currency: normalized, isActive: true },
    select: { currency: true, rateToSar: true, effectiveDate: true, source: true, isActive: true },
    orderBy: { effectiveDate: "desc" },
  });
  return resolveFixedRate(rows, normalized, onDate);
}

/** الحقول المخزّنة على المستند: المعادل بالريال مشتق من إجمالي المستند لا من تعديل الأسعار لاحقاً. */
export function fxDocumentFields(resolved: ResolvedCurrency, documentTotal: number) {
  if (!Number.isFinite(documentTotal) || documentTotal < 0) {
    throw new HttpError(422, "إجمالي المستند غير صالح", "FX_AMOUNT_INVALID");
  }
  return {
    documentCurrency: resolved.currency,
    fxRateToSar: resolved.rateToSar,
    fxEffectiveDate: resolved.effectiveDate ? new Date(`${resolved.effectiveDate}T00:00:00Z`) : null,
    fxSource: resolved.source,
    documentTotal: round2(documentTotal),
  };
}
