import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BANK_IMPORT_LIMITS,
  csvToMatrix,
  parseBankAmount,
  parseBankDate,
  parseBankStatementCsv,
  reconciliationTotals,
  suggestMatches,
  type MatchableVoucher,
} from "../src/lib/accounting/bank-statement";
import { DEFAULT_CAPABILITIES } from "../src/lib/capabilities";

function source(path: string): string {
  return readFileSync(path, "utf8");
}

function main() {
  // الأرقام العربية تُقرأ كـ 0-9 دون تحويل عملة.
  assert.equal(parseBankAmount("١٬٢٥٠٫٥٠"), 1250.5);
  assert.equal(parseBankAmount("ر.س 1,250.50"), 1250.5);
  assert.equal(parseBankAmount("(250.00)"), -250);
  assert.equal(parseBankAmount("250-"), -250);
  assert.equal(parseBankAmount("1.234.567,89"), 1234567.89);
  assert.equal(parseBankAmount("غير رقم"), null);
  assert.equal(parseBankDate("٢٠٢٦/١١/٢٩"), "2026-11-29");
  assert.equal(parseBankDate("29-11-2026"), "2026-11-29");
  assert.equal(parseBankDate("2026-02-30"), null);

  const csv = [
    "بعض بيانات البنك",
    "التاريخ,البيان,مبلغ,المرجع,العملة",
    "2026-11-20,تحويل وارد من عميل,1000.00,TRX-1,SAR",
    "21/11/2026,سحب آلي,(250.00),TRX-2,SAR",
    "2026-11-22,سطر ناقص,,TRX-3,SAR",
    "2026-11-23,تحويل بعملة أخرى,50.00,TRX-4,USD",
  ].join("\n");
  const parsed = parseBankStatementCsv(csv);
  assert.equal(parsed.rows.length, 3);
  assert.equal(parsed.errors.length, 1);
  assert.equal(parsed.errors[0].message, "مبلغ السطر غير صالح");
  assert.equal(parsed.rows[0].amount, 1000);
  assert.equal(parsed.rows[1].amount, -250);
  assert.equal(parsed.rows[2].currency, "USD");
  assert.ok(parsed.warnings.some((item) => item.includes("USD") && item.includes("دون تحويل")));
  assert.ok(parsed.warnings.some((item) => item.includes("تُخطّى 1 سطر")));

  const quoted = csvToMatrix('"a,b","c""d"\n"1","2"');
  assert.deepEqual(quoted[0], ["a,b", 'c"d']);

  const vouchers: MatchableVoucher[] = [
    { id: "v1", number: "RV-2026-00001", date: "2026-11-20", partyName: "عميل الأفق", reference: "TRX-1", signedAmount: 1000 },
    { id: "v2", number: "PV-2026-00002", date: "2026-11-21", partyName: "مورد", reference: null, signedAmount: -250 },
    { id: "v3", number: "RV-2026-00003", date: "2026-11-20", partyName: "آخر", reference: "TRX-1", signedAmount: 999.99 },
    { id: "v4", number: "RV-2026-00004", date: "2026-11-01", partyName: "قديم", reference: "TRX-1", signedAmount: 1000 },
  ];
  const suggestions = suggestMatches(
    { amount: 1000, bookingDate: "2026-11-20", description: "تحويل من عميل الأفق RV-2026-00001", reference: "TRX-1" },
    vouchers,
  );
  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].voucherId, "v1");
  assert.ok(suggestions[0].score >= 9);
  assert.ok(suggestions[0].reasons.includes("تطابق المرجع"));
  assert.equal(
    suggestMatches({ amount: 1000, bookingDate: "2026-11-20", description: "بلا مرجع", reference: null }, vouchers).length,
    1,
  );
  assert.equal(
    suggestMatches({ amount: 1000, bookingDate: "2026-11-20", description: "بلا مرجع", reference: null }, vouchers, 30).length,
    2,
  );
  assert.equal(suggestMatches({ amount: 1000, bookingDate: "2026-11-20", description: "", reference: null }, [], 3).length, 0);
  assert.equal(BANK_IMPORT_LIMITS.maxSuggestions, 5);

  const totals = reconciliationTotals([
    { amount: "100.00", status: "MATCHED" },
    { amount: "-40.50", status: "UNMATCHED" },
    { amount: "10.00", status: "IGNORED" },
  ]);
  assert.equal(totals.inflow, 110);
  assert.equal(totals.outflow, 40.5);
  assert.equal(totals.net, 69.5);
  assert.equal(totals.matched, 1);
  assert.equal(totals.unmatched, 1);
  assert.equal(totals.ignored, 1);
  assert.equal(totals.unmatchedNet, -40.5);

  // صلاحية مستقلة: accounting.view لا تكفي للمطابقة، والمصفوفات المخصصة لا تمنحها تلقائياً.
  assert.equal(DEFAULT_CAPABILITIES.ACCOUNTANT["accounting.view"], true);
  assert.equal(DEFAULT_CAPABILITIES.ACCOUNTANT["accounting.reconcile"], true);
  assert.equal(DEFAULT_CAPABILITIES.FINANCE_MANAGER["accounting.reconcile"], true);
  assert.equal(DEFAULT_CAPABILITIES.BRANCH_MANAGER["accounting.reconcile"], false);
  assert.equal(DEFAULT_CAPABILITIES.AUDITOR["accounting.reconcile"], false);
  assert.equal(DEFAULT_CAPABILITIES.CASHIER["accounting.reconcile"], false);

  const core = source("src/lib/accounting/bank-reconciliation-core.ts");
  assert.match(core, /pg_advisory_xact_lock/);
  assert.match(core, /BANK_VOUCHER_ALREADY_MATCHED/);
  assert.match(core, /BANK_MATCH_AMOUNT_MISMATCH/);
  assert.match(core, /BANK_MATCH_DATE_OUT_OF_RANGE/);
  assert.match(core, /BANK_STATEMENT_BRANCH_REQUIRED/);
  assert.match(core, /logTxEvent/);
  assert.doesNotMatch(core, /journalEntry\.create/);
  assert.doesNotMatch(core, /voucher\.create\(/);

  const importRoute = source("src/app/api/accounting/bank-statements/route.ts");
  assert.match(importRoute, /"bankStatement\.import"/);
  assert.match(importRoute, /requireBankReconciler/);
  const access = source("src/lib/accounting/bank-access.ts");
  assert.match(access, /accounting\.reconcile/);
  assert.match(access, /BANK_STATEMENT_BRANCH_REQUIRED/);
  const nav = source("src/components/layout/SidebarNav.tsx");
  assert.match(nav, /\/accounting\/bank-reconciliation/);
  assert.match(nav, /capability: "accounting\.reconcile"/);

  console.log("bank-reconciliation-smoke: OK");
}

main();
