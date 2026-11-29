import assert from "node:assert/strict";
import {
  CAPABILITIES,
  DEFAULT_CAPABILITIES,
  normalizeCapabilities,
  type CapabilityKey,
} from "../src/lib/capabilities";
import { ROLE_LEVEL, USER_ROLES } from "../src/lib/roles";

async function main() {
  const keys = CAPABILITIES.map((item) => item.key);
  assert.equal(new Set(keys).size, keys.length, "مفاتيح الصلاحيات يجب أن تكون فريدة");

  // كل دور معتمد له قيمة افتراضية وتراتبية صالحة — لا دور بلا مصفوفة
  assert.equal(Object.keys(DEFAULT_CAPABILITIES).length, USER_ROLES.length);
  for (const role of USER_ROLES) {
    assert.ok(DEFAULT_CAPABILITIES[role], `لا توجد قيم افتراضية للدور ${role}`);
    assert.ok(ROLE_LEVEL[role] >= 1, `لا توجد تراتبية للدور ${role}`);
  }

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

  // الأدوار الجديدة: المبيعات تبيع وتعرض، ولا تلمس المحاسبة أو إعدادات النظام
  assert.equal(DEFAULT_CAPABILITIES.SALES_REP["quotations.manage"], true);
  assert.equal(DEFAULT_CAPABILITIES.SALES_REP["invoices.create"], false);
  assert.equal(DEFAULT_CAPABILITIES.SALES_REP["accounting.view"], false);
  assert.equal(DEFAULT_CAPABILITIES.SALESPERSON["invoices.create"], true);
  assert.equal(DEFAULT_CAPABILITIES.SALES_SUPERVISOR["reports.view"], true);
  assert.equal(DEFAULT_CAPABILITIES.SALES_MANAGER["products.manage"], true);
  assert.equal(DEFAULT_CAPABILITIES.SALES_MANAGER["accounting.manage"], false);
  assert.equal(DEFAULT_CAPABILITIES.EXECUTIVE_MANAGER["accounting.manage"], true);
  assert.equal(DEFAULT_CAPABILITIES.EXECUTIVE_MANAGER["settings.manage"], false);
  assert.equal(DEFAULT_CAPABILITIES.EXECUTIVE_MANAGER["zatca.manage"], false);
  assert.equal(DEFAULT_CAPABILITIES.WAREHOUSE_MANAGER["inventory.manage"], true);
  assert.equal(DEFAULT_CAPABILITIES.WAREHOUSE_MANAGER["accounting.view"], false);

  // المشتريات: مدير المشتريات والمستودع يستلمان، والمدقق يقرأ فقط، والكاشير لا يرى شيئاً
  assert.equal(DEFAULT_CAPABILITIES.PURCHASING_MANAGER["purchase.view"], true);
  assert.equal(DEFAULT_CAPABILITIES.PURCHASING_MANAGER["purchase.manage"], true);
  assert.equal(DEFAULT_CAPABILITIES.WAREHOUSE_MANAGER["purchase.manage"], true);
  assert.equal(DEFAULT_CAPABILITIES.STORE_KEEPER["purchase.manage"], true);
  assert.equal(DEFAULT_CAPABILITIES.AUDITOR["purchase.view"], true);
  assert.equal(DEFAULT_CAPABILITIES.AUDITOR["purchase.manage"], false);
  assert.equal(DEFAULT_CAPABILITIES.CASHIER["purchase.view"], false);
  assert.equal(DEFAULT_CAPABILITIES.CASHIER["purchase.manage"], false);
  assert.equal(normalizeCapabilities(null)["purchase.manage"], false, "المفتاح الجديد fail-closed");

  assert.equal(DEFAULT_CAPABILITIES.AUDITOR["accounting.view"], true);
  assert.equal(DEFAULT_CAPABILITIES.AUDITOR["accounting.manage"], false);
  assert.equal(DEFAULT_CAPABILITIES.ENGINEER["pump.use"], true);

  // الموارد البشرية: مديرها وحده يملك الإدارة، والمحاسب يرى المسير دون تعديله
  assert.equal(DEFAULT_CAPABILITIES.HR_MANAGER["hr.view"], true);
  assert.equal(DEFAULT_CAPABILITIES.HR_MANAGER["hr.manage"], true);
  assert.equal(DEFAULT_CAPABILITIES.EXECUTIVE_MANAGER["hr.manage"], true);
  assert.equal(DEFAULT_CAPABILITIES.ACCOUNTANT["hr.view"], true);
  assert.equal(DEFAULT_CAPABILITIES.ACCOUNTANT["hr.manage"], false);
  assert.equal(DEFAULT_CAPABILITIES.CASHIER["hr.view"], false);
  assert.equal(DEFAULT_CAPABILITIES.AUDITOR["hr.manage"], false);
  assert.ok(ROLE_LEVEL.ADMIN > ROLE_LEVEL.EXECUTIVE_MANAGER);
  assert.ok(ROLE_LEVEL.EXECUTIVE_MANAGER > ROLE_LEVEL.SALESPERSON);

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
