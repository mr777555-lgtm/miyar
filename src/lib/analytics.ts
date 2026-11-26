/** تحليلات إدارية محلية: أعمار الذمم، تدفق نقدي متوقع من الاستحقاقات، ومقارنة فترية. */

export type AgingRow = {
  dueDate: Date | string | null;
  issueDate: Date | string;
  amountDue: number | string;
};

export type AgingBucket = { key: string; label: string; count: number; amountCents: number };

const BUCKETS = [
  { key: "current", label: "غير مستحق" },
  { key: "1_30", label: "1–30 يوماً" },
  { key: "31_60", label: "31–60 يوماً" },
  { key: "61_90", label: "61–90 يوماً" },
  { key: "over_90", label: "أكثر من 90 يوماً" },
] as const;

export function dayValue(value: Date | string): number {
  const date = value instanceof Date ? value : new Date(`${value.slice(0, 10)}T00:00:00Z`);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function ageBucket(dueDate: Date | string | null, asOf: Date | string): string {
  const asOfDay = dayValue(asOf);
  const day = dueDate ? dayValue(dueDate) : asOfDay;
  const overdue = Math.max(0, Math.round((asOfDay - day) / 86_400_000));
  if (overdue === 0) return "current";
  if (overdue <= 30) return "1_30";
  if (overdue <= 60) return "31_60";
  if (overdue <= 90) return "61_90";
  return "over_90";
}

export function buildAging(rows: AgingRow[], asOf: Date | string) {
  const buckets: AgingBucket[] = BUCKETS.map((bucket) => ({ ...bucket, count: 0, amountCents: 0 }));
  for (const row of rows) {
    const cents = Math.round(Number(row.amountDue) * 100);
    if (cents <= 0) continue;
    const bucket = buckets.find((item) => item.key === ageBucket(row.dueDate, asOf))!;
    bucket.count += 1;
    bucket.amountCents += cents;
  }
  return buckets;
}

export type ForecastWeek = { label: string; from: string; to: string; amountCents: number; invoices: number };

/** توقّع مبني على تواريخ الاستحقاق المعلنة — لا تنبؤ ذكاء اصطناعي ولا ضمان تحصيل. */
export function buildCashForecast(
  rows: Array<{ dueDate: Date | string | null; amountDue: number | string }>,
  from: Date | string,
  weeks = 4,
): ForecastWeek[] {
  const start = dayValue(from);
  const result: ForecastWeek[] = [];
  for (let week = 0; week < weeks; week++) {
    const weekStart = start + week * 7 * 86_400_000;
    const weekEnd = weekStart + 7 * 86_400_000;
    result.push({
      label: `الأسبوع ${week + 1}`,
      from: new Date(weekStart).toISOString().slice(0, 10),
      to: new Date(weekEnd - 86_400_000).toISOString().slice(0, 10),
      amountCents: 0,
      invoices: 0,
    });
  }
  for (const row of rows) {
    const cents = Math.round(Number(row.amountDue) * 100);
    if (cents <= 0 || !row.dueDate) continue;
    const day = dayValue(row.dueDate);
    const week = Math.floor((day - start) / (7 * 86_400_000));
    if (week >= 0 && week < result.length) {
      result[week].amountCents += cents;
      result[week].invoices += 1;
    }
  }
  return result;
}

export function periodDelta(currentCents: number, previousCents: number) {
  const deltaCents = currentCents - previousCents;
  const deltaPct = previousCents === 0 ? null : Math.round((deltaCents / previousCents) * 10_000) / 100;
  return { currentCents, previousCents, deltaCents, deltaPct };
}

/** نافذة زمنية صارحة: أيام GMT، طولها محدود، بلا تحليلات على كل السجلات. */
export function parseRange(from: string | null, to: string | null, maxDays = 366): { from: Date; to: Date } | null {
  if (!from || !to || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return null;
  const fromDate = new Date(`${from}T00:00:00Z`);
  const toDate = new Date(`${to}T00:00:00Z`);
  if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) return null;
  if (fromDate.toISOString().slice(0, 10) !== from || toDate.toISOString().slice(0, 10) !== to) return null;
  if (fromDate > toDate) return null;
  const days = Math.round((dayValue(toDate) - dayValue(fromDate)) / 86_400_000) + 1;
  if (days < 1 || days > maxDays) return null;
  return { from: fromDate, to: toDate };
}

/** نافذة افتراضية تنتهي اليوم؛ تُستخدم عند غياب المعاملات من الطلب. */
export function defaultRange(now: Date | string = new Date(), days = 90): { from: string; to: string } {
  const end = dayValue(now);
  const start = end - (Math.max(1, Math.min(366, days)) - 1) * 86_400_000;
  return {
    from: new Date(start).toISOString().slice(0, 10),
    to: new Date(end).toISOString().slice(0, 10),
  };
}
