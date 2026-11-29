/**
 * حسابات الموارد البشرية الخالصة (بلا قاعدة بيانات) — قابلة للاختبار مباشرة.
 * كل المبالغ بالهللات؛ عطلة نهاية الأسبوع في السعودية الجمعة والسبت.
 */

export const MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export type MonthRange = {
  start: Date;
  endExclusive: Date;
  year: number;
  month: number;
};

/** الشهر بصيغة YYYY-MM فقط؛ أي صيغة أخرى تُرفض (fail closed). */
export function parseMonth(value: unknown): MonthRange | null {
  if (typeof value !== "string") return null;
  const match = MONTH_PATTERN.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const start = new Date(Date.UTC(year, month - 1, 1));
  const endExclusive = new Date(Date.UTC(year, month, 1));
  if (start.getUTCFullYear() !== year || start.getUTCMonth() !== month - 1) return null;
  return { start, endExclusive, year, month };
}

/** تاريخ يوم بصيغة YYYY-MM-DD؛ التحويل عبر UTC حتى لا يتزحزح بسبب التوقيت المحلي. */
export function parseDay(value: unknown): Date | null {
  if (typeof value !== "string" || !DAY_PATTERN.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10) === value ? date : null;
}

function isWorkday(date: Date): boolean {
  const day = date.getUTCDay();
  return day !== 5 && day !== 6; // الجمعة والسبت
}

/** عدّ أيام العمل (الأحد–الخميس) في نطاق [start, endExclusive). */
export function workdays(start: Date, endExclusive: Date): number {
  let count = 0;
  for (let cursor = new Date(start.getTime()); cursor < endExclusive; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    if (isWorkday(cursor)) count += 1;
  }
  return count;
}

/** أيام الإجازة المحسوبة: أيام العمل داخل النطاق، بما في ذلك طرفيه. */
export function leaveDays(startISO: string, endISO: string): number {
  const start = parseDay(startISO);
  const end = parseDay(endISO);
  if (!start || !end || end < start) return 0;
  const next = new Date(end.getTime());
  next.setUTCDate(next.getUTCDate() + 1);
  return workdays(start, next);
}

export type PayrollInput = {
  salaryCents: number;
  presentDays: number;
  leaveDays?: number;
  workdays: number;
  allowancesCents?: number;
  deductionsCents?: number;
};

export type PayrollResult = {
  paidDays: number;
  baseCents: number;
  allowancesCents: number;
  deductionsCents: number;
  netCents: number;
};

/** راتب الشهر يُقسَّم على أيام العمل، ويُحتسب يوم الإجازة المعتمدة ضمن المدفوع. */
export function calculatePayroll(input: PayrollInput): PayrollResult {
  const salary = Math.max(0, Math.floor(input.salaryCents));
  const totalWorkdays = Math.max(0, Math.floor(input.workdays));
  const paidDays = Math.min(
    Math.max(0, Math.floor(input.presentDays)) + Math.max(0, Math.floor(input.leaveDays ?? 0)),
    totalWorkdays,
  );
  const baseCents = totalWorkdays > 0 ? Math.round((salary * paidDays) / totalWorkdays) : 0;
  const allowancesCents = Math.max(0, Math.floor(input.allowancesCents ?? 0));
  const deductionsCents = Math.max(0, Math.floor(input.deductionsCents ?? 0));
  return {
    paidDays,
    baseCents,
    allowancesCents,
    deductionsCents,
    netCents: Math.max(0, baseCents + allowancesCents - deductionsCents),
  };
}

export type PayrollExportRow = {
  employeeNumber: string;
  nameAr: string;
  presentDays: number;
  leaveDays: number;
  baseCents: number;
  allowancesCents: number;
  deductionsCents: number;
  netCents: number;
};

function csvCell(value: string | number): string {
  let text = String(value);
  // حقول الاسم/الرقم قابلة للإدخال من المستخدم؛ منع تفسيرها كصيغة في Excel/Google Sheets.
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** ملف CSV بترميز UTF-8 مع BOM ليفتحه Excel بالعربية بشكل صحيح. */
export function payrollCsv(month: string, rows: PayrollExportRow[]): string {
  const header = [
    "الشهر", "رقم الموظف", "الاسم", "أيام الحضور", "أيام الإجازة",
    "الراتب الأساسي (ر.س.)", "بدلات (ر.س.)", "خصومات (ر.س.)", "الصافي (ر.س.)",
  ];
  const lines = [header.map(csvCell).join(",")];
  for (const row of rows) {
    lines.push([
      month,
      row.employeeNumber,
      row.nameAr,
      row.presentDays,
      row.leaveDays,
      (row.baseCents / 100).toFixed(2),
      (row.allowancesCents / 100).toFixed(2),
      (row.deductionsCents / 100).toFixed(2),
      (row.netCents / 100).toFixed(2),
    ].map(csvCell).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
