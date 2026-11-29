/** نسبة ضريبة الصنف في نقطة البيع؛ القيمة الافتراضية 15% عند غيابها أو فسادها. */
export function effectiveVatRate(value: number | string | null | undefined): number {
  const normalized = typeof value === "string" ? value.trim() : value;
  const rate = Number(normalized === null || normalized === undefined || normalized === "" ? 0.15 : normalized);
  return Number.isFinite(rate) && rate >= 0 && rate <= 1 ? rate : 0.15;
}
