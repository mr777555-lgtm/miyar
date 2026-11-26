import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ageBucket,
  buildAging,
  buildCashForecast,
  dayValue,
  defaultRange,
  parseRange,
  periodDelta,
} from "../src/lib/analytics";
import { formatCurrency, formatDateAr } from "../src/lib/utils";

function source(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

function main() {
  const asOf = "2026-11-27";
  assert.equal(ageBucket(null, asOf), "current", "الفاتورة بلا استحقاق تُعد غير مستحقة");
  assert.equal(ageBucket("2026-11-26", asOf), "1_30");
  assert.equal(ageBucket("2026-10-27", asOf), "31_60");
  assert.equal(ageBucket("2026-09-27", asOf), "61_90");
  assert.equal(ageBucket("2026-08-27", asOf), "over_90");
  assert.equal(ageBucket("2026-11-28", asOf), "current", "الاستحقاق المستقبلي لا يُعد متأخراً");

  const aging = buildAging([
    { dueDate: "2026-11-27", issueDate: "2026-11-01", amountDue: 100 },
    { dueDate: "2026-11-26", issueDate: "2026-11-01", amountDue: "50.25" },
    { dueDate: "2026-09-27", issueDate: "2026-09-01", amountDue: 0 },
    { dueDate: "2026-08-27", issueDate: "2026-08-01", amountDue: -5 },
  ], asOf);
  assert.equal(aging[0].amountCents, 10_000);
  assert.equal(aging[1].amountCents, 5_025);
  assert.equal(aging[3].count, 0, "المبالغ غير الموجبة لا تدخل الأعمار");
  assert.equal(aging.reduce((sum, bucket) => sum + bucket.count, 0), 2);

  const forecast = buildCashForecast([
    { dueDate: "2026-11-28", amountDue: 150 },
    { dueDate: "2026-12-05", amountDue: 200 },
    { dueDate: null, amountDue: 999 },
    { dueDate: "2026-01-01", amountDue: 999 },
  ], asOf, 4);
  assert.equal(forecast.length, 4);
  assert.equal(forecast[0].from, "2026-11-27");
  assert.equal(forecast[0].to, "2026-12-03");
  assert.equal(forecast[0].amountCents, 15_000);
  assert.equal(forecast[1].amountCents, 20_000);
  assert.equal(forecast[2].amountCents, 0);
  assert.equal(forecast.reduce((sum, week) => sum + week.invoices, 0), 2);

  assert.deepEqual(periodDelta(12_000, 10_000), {
    currentCents: 12_000, previousCents: 10_000, deltaCents: 2_000, deltaPct: 20,
  });
  assert.equal(periodDelta(5_000, 0).deltaPct, null, "لا نسبة مئوية عندما يكون الأساس صفراً");

  assert.equal(parseRange("2026-11-01", "2026-11-27", 366) !== null, true);
  assert.equal(parseRange("2026-11-27", "2026-11-01", 366), null);
  assert.equal(parseRange("2026-01-01", "2027-06-01", 366), null);
  assert.equal(parseRange("27/11/2026", "2026-11-27", 366), null);
  const fallback = defaultRange("2026-11-27", 90);
  assert.equal(fallback.to, "2026-11-27");
  assert.equal((dayValue(fallback.to) - dayValue(fallback.from)) / 86_400_000, 89);
  assert.notEqual(parseRange(fallback.from, fallback.to), null);

  // الأرقام لاتينية في كل ما يظهر للمستخدم
  assert.equal(/[\u0660-\u0669]/.test(formatDateAr("2026-11-27T00:00:00Z")), false);
  assert.equal(/[\u0660-\u0669]/.test(formatCurrency(1234.5)), false);
  assert.match(formatCurrency(1234.5), /ر\.س\./);

  const api = source("src/app/api/reports/analytics/route.ts");
  for (const pattern of [
    'capability: "reports.view"',
    "parseRange(",
    "take: MAX_RECEIVABLES",
    "tenantId: user.tenantId",
    "buildAging(",
    "buildCashForecast(",
  ]) {
    assert.match(api, new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `مفقود في API التحليلات: ${pattern}`);
  }
  assert.match(source("src/app/(dashboard)/reports/page.tsx"), /<AnalyticsPanel \/>/);

  console.log("analytics-smoke: ok");
}

main();
