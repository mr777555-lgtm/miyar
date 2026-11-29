import assert from "node:assert/strict";
import { parseRange, defaultRange } from "../src/lib/analytics";
import { mergeLatest } from "../src/lib/audit-merge";
import { scopedIdempotencyKey, readIdempotencyKey } from "../src/lib/idempotency";
import { planImportChunk, planStockChanges, remapRacedProducts, type BatchRow } from "../src/lib/import-batch";
import { buildImportIndex } from "../src/lib/import-index";
import { effectiveVatRate } from "../src/lib/pos/vat";
import { auditCsv, type AuditRow } from "../src/lib/security/audit-log";
import { payrollCsv } from "../src/lib/hr/payroll";
import { acceptanceConfirmed } from "../src/lib/zatca/client";
import { chainChecks } from "../src/lib/zatca/preflight";
import { findStockShortage, type StockAvailability } from "../src/lib/stock";
import { riyadhDateKey, formatDateAr, formatDateTimeAr } from "../src/lib/utils";
import { submissionDecision, submissionStageFor } from "../src/lib/zatca/submission-guard";

const row = (id: string, time: number): AuditRow => ({
  id,
  createdAt: new Date(time),
  tenantId: "tenant",
  userId: null,
  action: "A",
  entity: "E",
  entityId: null,
  changes: null,
  ipAddress: null,
  userAgent: null,
});

const baseRow: BatchRow = {
  name: "صنف",
  nameAr: "",
  sku: "",
  barcode: "",
  salePrice: 10,
  purchasePrice: null,
  vatRate: 0.15,
  unit: "PIECE",
  quantity: 0,
  reorderLevel: 0,
  category: "",
  description: "",
};

function main() {
  // 1) منع التكرار: الفصل بين العمليات وتجزئة المفتاح الطويل قبل التخزين.
  assert.notEqual(scopedIdempotencyKey("quotation.create", "abcdefgh"), scopedIdempotencyKey("invoice.create", "abcdefgh"));
  const longKey = scopedIdempotencyKey("quotation.create", "x".repeat(200));
  assert.ok(longKey.length <= 120);
  assert.match(longKey, /^[0-9a-f]{64}$/);
  assert.equal(readIdempotencyKey("abcdefgh"), "abcdefgh");
  assert.throws(() => readIdempotencyKey("short"), /INVALID_IDEMPOTENCY_KEY/);

  // 2) يوم العمل بتوقيت الرياض، والأرقام لاتينية في العرض.
  assert.equal(riyadhDateKey("2026-01-01T21:30:00Z"), "2026-01-02");
  assert.equal(riyadhDateKey("2026-01-01T00:30:00Z"), "2026-01-01");
  for (const text of [formatDateAr("2026-01-02T00:00:00Z"), formatDateTimeAr("2026-01-02T00:00:00Z")]) {
    assert.ok(!/[٠-٩]/.test(text), `أرقام غير لاتينية: ${text}`);
    assert.ok(text.includes("2026"), `سنة مفقودة: ${text}`);
  }

  // 3) نسبة ضريبة الصنف في نقطة البيع، مع افتراض آمن عند القيم الفاسدة.
  assert.equal(effectiveVatRate(0.05), 0.05);
  assert.equal(effectiveVatRate("0"), 0);
  assert.equal(effectiveVatRate(undefined), 0.15);
  assert.equal(effectiveVatRate(5), 0.15);
  assert.equal(effectiveVatRate("غير رقم"), 0.15);
  assert.equal(effectiveVatRate(""), 0.15);

  // 4) مرحلة ZATCA تُشتق من نوع الفاتورة، ولا تعتمد على مدخل العميل.
  assert.equal(submissionStageFor("STANDARD"), "CLEARANCE");
  assert.equal(submissionStageFor("STANDARD_B2B"), "CLEARANCE");
  assert.equal(submissionStageFor("SIMPLIFIED"), "REPORTING");
  assert.equal(submissionDecision([{ status: "PENDING" }]), "IN_DOUBT");
  assert.equal(submissionDecision([{ status: "ERROR" }]), "IN_DOUBT");
  assert.equal(submissionDecision([{ status: "REJECTED" }]), "ALLOW");

  // 5) الرصيد المطلوب يُجمَّع قبل المقارنة، والحجز يُحترم عند البيع المباشر.
  const stockRows: StockAvailability[] = [{ id: "s1", productId: "p1", quantity: 10, reserved: 2 }];
  assert.equal(findStockShortage(
    [{ productId: "p1", quantity: 6 }, { productId: "p1", quantity: 6 }], stockRows, false,
  )?.requested, 12);
  assert.equal(findStockShortage(
    [{ productId: "p1", quantity: 9 }], stockRows, true,
  )?.available, 8);
  assert.equal(findStockShortage([{ productId: "p1", quantity: 8 }], stockRows, true), null);

  // 6) تخطيط الاستيراد: صفوف مكرّرة تُجمَّع في منتج واحد، والحركات تحتفظ بالدلالة.
  const index = buildImportIndex([], [{ id: "cat-1", code: "CAT" }], []);
  const plan = planImportChunk([
    { ...baseRow, name: "أ", sku: "S1", category: "CAT", quantity: 5 },
    { ...baseRow, name: "أ", sku: "S1", category: "CAT", quantity: 8 },
    { ...baseRow, name: "ب", barcode: "B1", quantity: 2 },
  ], index);
  assert.equal(plan.newProducts.length, 2);
  assert.equal(plan.updates.length, 1);
  assert.equal(plan.products[0]!.id, plan.products[1]!.id);
  assert.equal(plan.products[0]!.patch.categoryId, "cat-1");
  const id = plan.products[0]!.id;
  const changes = planStockChanges(plan.products, new Map());
  const forId = changes.movements.filter((movement) => movement.productId === id);
  assert.equal(forId.length, 2);
  assert.equal(forId[0]!.type, "OPENING");
  assert.equal(forId[0]!.quantity, 5);
  assert.equal(forId[1]!.type, "ADJUSTMENT");
  assert.equal(forId[1]!.quantity, 3);
  assert.equal(changes.stocks.find((stock) => stock.productId === id)?.quantity, 8);

  // 7) سباق الإنشاء: يُعاد ربط المعرّف المؤقت بالمعرّف الحقيقي قبل كتابة المخزون.
  const raced = planImportChunk([{ ...baseRow, name: "ج", sku: "S2" }], buildImportIndex([], [], []));
  remapRacedProducts(raced, index, [{ id: "real-2", sku: "S2", barcode: null }]);
  assert.equal(raced.products[0]!.id, "real-2");
  assert.equal(index.products.get("sku:S2"), "real-2");

  // 8) تعقيم CSV يشمل القيم المتداخلة داخل حقل التغييرات، لا بداية الخلية فقط.
  const csv = auditCsv([{ ...row("r1", 1), action: "=CMD()", changes: { nested: "@SUM(A1)" } }]);
  assert.ok(csv.includes("'=CMD()"), "حقن صيغة في الإجراء");
  assert.ok(csv.includes("'@SUM(A1)"), "حقن صيغة داخل التغييرات");

  // 9) دمج سجلات التدقيق مرتّب ومحدد بعدد الصفوف، دون فرز كامل في الذاكرة.
  const a = [row("a3", 3), row("a1", 1)];
  const b = [row("b2", 2), row("b0", 0)];
  assert.deepEqual(mergeLatest(a, b, 10).map((item) => item.id), ["a3", "b2", "a1", "b0"]);
  assert.deepEqual(mergeLatest(a, b, 2).map((item) => item.id), ["a3", "b2"]);
  // تعادل الوقت يُحسم بمعرّف ثابت حتى لا يتغير الترتيب بين الدفعات.
  assert.deepEqual(
    mergeLatest([row("z", 5), row("a", 5)], [row("m", 5)], 3).map((item) => item.id),
    ["z", "m", "a"],
  );

  // 10) النوافذ الزمنية صريحة ومحدودة: لا استعلامات مفتوحة على كل السجلات.
  assert.equal(parseRange("2026-02-30", "2026-03-01"), null);
  assert.equal(parseRange("2026-01-02", "2026-01-01"), null);
  assert.equal(parseRange("2026-01-01", "2027-12-31", 366), null);
  assert.ok(parseRange("2026-01-01", "2026-01-02"));
  assert.deepEqual(defaultRange("2026-01-10", 7), { from: "2026-01-04", to: "2026-01-10" });

  // 11) القبول لا يُستنتج من HTTP وحده، ونافذة السلسلة لا تُقارن بتجزئة التأسيس.
  assert.equal(acceptanceConfirmed(true, JSON.stringify({ accepted: true })), true);
  assert.equal(acceptanceConfirmed(true, JSON.stringify({ status: "WARNING" })), false);
  assert.equal(acceptanceConfirmed(true, "OK"), false);
  assert.equal(acceptanceConfirmed(false, JSON.stringify({ accepted: true })), false);
  const window = [{ icv: 5, invoiceHash: "h5", previousHash: "h4" }];
  assert.equal(chainChecks(window, "genesis", false).find((c) => c.id === "chain")?.status, "pass");
  assert.equal(chainChecks(window, "genesis", true).find((c) => c.id === "chain")?.status, "fail");

  // 12) تصدير الرواتب يمنع حقن الصيغ في رقم الموظف والاسم.
  const payroll = payrollCsv("2026-11", [{
    employeeNumber: "=1+1",
    nameAr: "@SUM(A1)",
    presentDays: 1,
    leaveDays: 0,
    baseCents: 100,
    allowancesCents: 0,
    deductionsCents: 0,
    netCents: 100,
  }]);
  assert.match(payroll, /'=1\+1/);
  assert.match(payroll, /'@SUM\(A1\)/);

  console.log("✅ Audit regressions: idempotency + dates + VAT + ZATCA stage + stock + import + CSV + ranges + acceptance + payroll");
}

try {
  main();
} catch (error) {
  console.error(error);
  process.exit(1);
}
