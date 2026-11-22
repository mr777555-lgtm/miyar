import assert from "node:assert/strict";
import {
  CAPABILITIES,
  DEFAULT_CAPABILITIES,
  normalizeCapabilities,
  type CapabilityKey,
} from "../src/lib/capabilities";

async function main() {
  const keys = CAPABILITIES.map((item) => item.key);
  assert.equal(new Set(keys).size, keys.length, "مفاتيح الصلاحيات يجب أن تكون فريدة");

  // المتحكم/مدير الشركة الافتراضي يملك كل شيء
  for (const key of keys) {
    assert.equal(DEFAULT_CAPABILITIES.ADMIN[key as CapabilityKey], true);
  }

  // أمين الصندوق: يبيع ولا يرى المحاسبة ولا يضبط النظام
  assert.equal(DEFAULT_CAPABILITIES.CASHIER["invoices.create"], true);
  assert.equal(DEFAULT_CAPABILITIES.CASHIER["customers.manage"], true);
  assert.equal(DEFAULT_CAPABILITIES.CASHIER["accounting.view"], false);
  assert.equal(DEFAULT_CAPABILITIES.CASHIER["reports.view"], false);
  assert.equal(DEFAULT_CAPABILITIES.CASHIER["settings.manage"], false);
  assert.equal(DEFAULT_CAPABILITIES.CASHIER["invoices.clearance"], false);

  // المحاسب يرى ويدير كل شيء ما عدا إعدادات الشركة والتسجيل
  assert.equal(DEFAULT_CAPABILITIES.ACCOUNTANT["accounting.manage"], true);
  assert.equal(DEFAULT_CAPABILITIES.ACCOUNTANT["invoices.clearance"], true);
  assert.equal(DEFAULT_CAPABILITIES.ACCOUNTANT["settings.manage"], false);
  assert.equal(DEFAULT_CAPABILITIES.ACCOUNTANT["zatca.manage"], false);

  // fail-closed: أي مفتاح غير معروف أو قيمة غير صحيحة لا تمنح صلاحية
  const normalized = normalizeCapabilities({
    "invoices.create": true,
    "accounting.view": "true",
    "unknown.capability": true,
  });
  assert.equal(normalized["invoices.create"], true);
  assert.equal(normalized["accounting.view"], false);
  assert.equal((normalized as Record<string, unknown>)["unknown.capability"], undefined);
  assert.equal(normalizeCapabilities(null)["products.view"], false);

  console.log("✅ Capability matrix/defaults: OK");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
