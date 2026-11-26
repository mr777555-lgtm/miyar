import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { calculatePayroll, leaveDays, parseDay, parseMonth, payrollCsv, workdays } from "../src/lib/hr/payroll";
import { attendanceSchema, contractSchema, leaveSchema, payrollRunSchema } from "../src/lib/hr/schemas";

function source(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

function main() {
  // الشهر وتاريخ اليوم: رفض صارم لأي صيغة أخرى
  const nov = parseMonth("2026-11");
  assert.ok(nov);
  assert.equal(workdays(nov.start, nov.endExclusive), 22); // نوفمبر 2026: عطلة الجمعة والسبت
  assert.equal(parseMonth("2026-13"), null);
  assert.equal(parseMonth("11/2026"), null);
  assert.equal(parseDay("2026-02-30"), null);
  assert.ok(parseDay("2026-11-01"));

  // أيام الإجازة: أيام العمل فقط، بطرفي النطاق
  assert.equal(leaveDays("2026-11-01", "2026-11-06"), 5);
  assert.equal(leaveDays("2026-11-06", "2026-11-08"), 1); // الجمعة والسبت لا تُحتسب
  assert.equal(leaveDays("2026-11-09", "2026-11-01"), 0);

  // مسير الرواتب: تناسب مع أيام العمل + بدلات وخصومات، بلا سالب
  const half = calculatePayroll({ salaryCents: 500_000, presentDays: 11, leaveDays: 0, workdays: 22 });
  assert.equal(half.baseCents, 250_000);
  assert.equal(half.netCents, 250_000);
  const adjusted = calculatePayroll({
    salaryCents: 500_000, presentDays: 11, leaveDays: 5, workdays: 22,
    allowancesCents: 10_000, deductionsCents: 5_000,
  });
  assert.equal(adjusted.paidDays, 16);
  assert.equal(adjusted.baseCents, 363_636);
  assert.equal(adjusted.netCents, 368_636);
  assert.equal(calculatePayroll({ salaryCents: 100, presentDays: 1, workdays: 0 }).netCents, 0);
  assert.equal(calculatePayroll({ salaryCents: 100, presentDays: 1, workdays: 1, deductionsCents: 999 }).netCents, 0);

  // التصدير CSV: BOM + أرقام لاتينية بمنزلتين
  const csv = payrollCsv("2026-11", [{
    employeeNumber: "EMP-1", nameAr: "أحمد", presentDays: 11, leaveDays: 0,
    baseCents: 250_000, allowancesCents: 0, deductionsCents: 0, netCents: 250_000,
  }]);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.match(csv, /الصافي \(ر\.س\.\)/);
  assert.match(csv, /2500\.00/);
  assert.doesNotMatch(csv, /[٠-٩]/);

  // صيغ الإدخال ترفض التواريخ والشهور غير الصالحة
  assert.equal(attendanceSchema.safeParse({ employeeId: "not-uuid", date: "2026-11-01" }).success, false);
  assert.equal(attendanceSchema.safeParse({ employeeId: "4fbabe84-6b00-40b2-b70a-54ac5b280c9a", date: "2026-11-31" }).success, false);
  assert.equal(leaveSchema.safeParse({
    employeeId: "4fbabe84-6b00-40b2-b70a-54ac5b280c9a", startDate: "2026-11-09", endDate: "2026-11-01",
  }).success, false);
  assert.equal(contractSchema.safeParse({
    employeeId: "4fbabe84-6b00-40b2-b70a-54ac5b280c9a", position: "مهندس", startDate: "2026-11-01",
    endDate: "2026-10-01", salaryCents: 100000,
  }).success, false);
  assert.equal(payrollRunSchema.safeParse({ month: "2026-11" }).success, true);
  assert.equal(payrollRunSchema.safeParse({ month: "2026-11-01" }).success, false);

  // ثوابت الأمان في المسارات: صلاحية + نطاق الشركة + تصدير بلا قيد محاسبي
  const employees = source("src/app/api/hr/employees/route.ts");
  assert.match(employees, /capability: "hr\.view"/);
  assert.match(employees, /capability: "hr\.manage"/);
  assert.match(employees, /tenantId: user\.tenantId/);
  const payroll = source("src/app/api/hr/payroll/route.ts");
  assert.match(payroll, /APPROVED/);
  assert.match(payroll, /calculatePayroll\(/);
  const exported = source("src/app/api/hr/payroll/export/route.ts");
  assert.match(exported, /payrollCsv\(/);
  assert.doesNotMatch(exported, /journal|JournalEntry|voucher/);

  console.log("✅ HR: أيام عمل/إجازات/مسير/تصدير + عزل شركة وصلاحيات: OK");
}

try {
  main();
} catch (error) {
  console.error(error);
  process.exit(1);
}
