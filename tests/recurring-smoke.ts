import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { CAPABILITIES, applyBranchCapabilities, DEFAULT_CAPABILITIES } from "../src/lib/capabilities";
import { HttpError } from "../src/lib/errors";
import {
  addMonthsClamped,
  assertDistinctApprover,
  isRecurringDue,
  isRecurringLimitReached,
  isoDay,
  nextOccurrence,
  todayUtc,
} from "../src/lib/recurring";
import { parseIsoDate, recurringTemplateSchema } from "../src/validators/recurring";

const root = path.resolve(__dirname, "..");
const source = (relative: string) => readFile(path.join(root, relative), "utf8");

async function main() {
  const key = "invoices.recurringApprove" as const;
  const keys = CAPABILITIES.map((item) => item.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(keys.includes(key), "اعتماد المتكررة صلاحية مستقلة في المصفوفة");
  assert.equal(DEFAULT_CAPABILITIES.ADMIN[key], true);
  assert.equal(DEFAULT_CAPABILITIES.BRANCH_MANAGER[key], true);
  assert.equal(DEFAULT_CAPABILITIES.SALES_MANAGER[key], false, "من ينشئ القالب لا يعتمده افتراضياً");
  assert.equal(DEFAULT_CAPABILITIES.CASHIER[key], false);
  const granted = applyBranchCapabilities(DEFAULT_CAPABILITIES.BRANCH_MANAGER, { [key]: true });
  assert.equal(granted[key], true);
  const escalated = applyBranchCapabilities(DEFAULT_CAPABILITIES.SALES_MANAGER, { [key]: true });
  assert.equal(escalated[key], false, "قيود الفرع لا تمنح صلاحية لم تمنحها مصفوفة الشركة");

  const jan31 = new Date(Date.UTC(2026, 0, 31));
  assert.equal(isoDay(addMonthsClamped(jan31, 1)), "2026-02-28");
  assert.equal(isoDay(nextOccurrence(jan31, "MONTHLY", 1)), "2026-02-28");
  assert.equal(isoDay(nextOccurrence(jan31, "QUARTERLY", 1)), "2026-04-30");
  assert.equal(isoDay(nextOccurrence(jan31, "YEARLY", 1)), "2027-01-31");
  assert.equal(isoDay(nextOccurrence(jan31, "WEEKLY", 2)), "2026-02-14");
  const today = todayUtc();
  assert.equal(isRecurringDue(today, null, today), true);
  const tomorrow = new Date(today.getTime() + 86_400_000);
  assert.equal(isRecurringDue(tomorrow, null, today), false);
  assert.equal(isRecurringDue(today, new Date(today.getTime() - 86_400_000), today), false);
  assert.equal(isRecurringLimitReached(2, 2), true);
  assert.equal(isRecurringLimitReached(2, null), false);
  assert.throws(
    () => assertDistinctApprover("same", "same", false),
    (error: unknown) => error instanceof HttpError && error.status === 403,
  );
  assert.doesNotThrow(() => assertDistinctApprover("same", "same", true), "المتحكم وحده استثناء مقصود");

  assert.equal(parseIsoDate("2026-02-30"), null);
  const future = new Date(today.getTime() + 86_400_000).toISOString().slice(0, 10);
  const valid = {
    name: "اشتراك شهري", customerId: "11111111-1111-4111-8111-111111111111",
    type: "SIMPLIFIED", paymentMethod: "CASH", frequency: "MONTHLY", intervalCount: 1,
    nextIssueDate: future, endDate: null, maxOccurrences: 12, pricesIncludeVat: false,
    lines: [{ name: "خدمة", quantity: 1, unitPrice: 100, taxRate: 0.15 }],
  };
  assert.equal(recurringTemplateSchema.safeParse(valid).success, true);
  assert.equal(recurringTemplateSchema.safeParse({ ...valid, nextIssueDate: "2020-01-01" }).success, false);
  assert.equal(recurringTemplateSchema.safeParse({ ...valid, endDate: "2020-01-01" }).success, false);
  assert.equal(recurringTemplateSchema.safeParse({ ...valid, lines: [] }).success, false);

  const schema = await source("prisma/schema.prisma");
  for (const marker of [
    "enum RecurringFrequency", "enum RecurringTemplateStatus", "enum RecurringApprovalStatus",
    "enum RecurringRunStatus", "model RecurringInvoiceTemplate", "model RecurringInvoiceLine",
    "model RecurringInvoiceRun", "@@unique([templateId, scheduledFor])", "@@unique([invoiceId])",
  ]) {
    assert.ok(schema.includes(marker), `مخطط البيانات يفتقد: ${marker}`);
  }
  const migration = await source("prisma/migrations/20261129120000_add_recurring_invoices/migration.sql");
  assert.ok(migration.includes('CREATE TYPE "RecurringFrequency"'));
  assert.ok(migration.includes('CREATE UNIQUE INDEX "RecurringInvoiceRun_invoiceId_key"'));

  const core = await source("src/lib/recurring-core.ts");
  assert.ok(core.includes("issueInvoice(") && core.includes("respectReservation: true"), "الإصدار عبر نواة ZATCA دون سرقة مخزون محجوز");
  assert.ok(core.includes("assertDistinctApprover(") && core.includes("nextOccurrence(run.scheduledFor"));
  assert.ok(core.includes("status: \"DRAFT\"") && core.includes("approvalStatus: \"PENDING\""), "القالب لا يُعتمد تلقائياً");
  assert.ok(core.includes("status: \"PENDING_APPROVAL\""), "طلب الإصدار يبقى معلّقاً");

  const create = await source("src/app/api/recurring-invoices/route.ts");
  assert.ok(create.includes('capability: "invoices.create"') && create.includes('"recurringTemplate.create"'));
  const approval = await source("src/app/api/recurring-invoices/[id]/approval/route.ts");
  assert.ok(approval.includes('capability: "invoices.recurringApprove"'));
  const run = await source("src/app/api/recurring-invoices/[id]/run/route.ts");
  assert.ok(run.includes("const derivedKey") && run.includes('"recurringRun.request"'));
  assert.ok(!run.includes("requestedScheduledFor"), "العميل لا يختار تاريخ الإصدار");
  const runApproval = await source("src/app/api/recurring-invoices/runs/[id]/approval/route.ts");
  assert.ok(runApproval.includes("approveRecurringRunTx(") && runApproval.includes('"recurringRun.approve"'));
  const api = await source("src/lib/api.ts");
  assert.ok(api.includes("RECURRING_SEPARATION_OF_DUTIES") && api.includes("RECURRING_NOT_DUE"));
  const nav = await source("src/components/layout/SidebarNav.tsx");
  assert.ok(nav.includes('href: "/recurring-invoices"'));
  const page = await source("src/app/(dashboard)/recurring-invoices/page.tsx");
  assert.ok(page.includes("قالب معتمد مسبقاً") && page.includes("اعتماد وإصدار"));

  console.log("✅ Recurring: صلاحية/فصل مهام/دوريات/اعتماد/idempotency/ربط واجهة: OK");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
