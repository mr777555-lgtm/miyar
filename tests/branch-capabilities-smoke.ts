import assert from "node:assert/strict";
import {
  applyBranchCapabilities,
  DEFAULT_CAPABILITIES,
  normalizeCapabilities,
} from "../src/lib/capabilities";

async function main() {
  const base = DEFAULT_CAPABILITIES.CASHIER;
  assert.equal(base["invoices.create"], true);
  assert.equal(base["accounting.view"], false);

  // قيود الفرع تُقيّد ولا تُوسّع: لا تستطيع منح محاسبة لكاشير ممنوع منها أصلاً.
  const scoped = applyBranchCapabilities(base, {
    "invoices.create": true,
    "customers.manage": false,
    "accounting.view": true,
    "unknown.key": true,
  });
  assert.equal(scoped["invoices.create"], true);
  assert.equal(scoped["customers.manage"], false);
  assert.equal(scoped["accounting.view"], false, "الفرع لا يمنح صلاحية لم تمنحها الشركة");
  assert.equal((scoped as Record<string, unknown>)["unknown.key"], undefined);

  // غياب أي قيد صريح يعني رفضاً داخل الفرع (fail closed).
  const partial = applyBranchCapabilities(DEFAULT_CAPABILITIES.ACCOUNTANT, { "accounting.view": true });
  assert.equal(partial["accounting.view"], true);
  assert.equal(partial["invoices.create"], false);

  // normalize يرفض القيم غير المنطقية قبل التقاطع.
  const normalized = normalizeCapabilities({ "invoices.view": "true", "products.view": true });
  assert.equal(normalized["invoices.view"], false);
  assert.equal(normalized["products.view"], true);

  console.log("✅ Branch capabilities: تقاطع صارم بلا توسيع صلاحية");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
