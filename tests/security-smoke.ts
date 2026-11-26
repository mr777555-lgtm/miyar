import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { openZatcaSecret, sealZatcaSecret } from "../src/lib/zatca/secrets";
import { generateCompanyCsr } from "../src/lib/zatca/csr";
import { publicZatcaResult } from "../src/lib/zatca/redact";
import { scopedIdempotencyKey } from "../src/lib/idempotency";

const root = path.resolve(__dirname, "..");
const source = (relative: string) => readFile(path.join(root, relative), "utf8");

async function main() {
  // 1) أسرار ZATCA مشفّرة فعلياً، والعبث بالحقل مرفوض (GCM auth tag)
  process.env.ZATCA_SECRET_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  process.env.ZATCA_REQUIRE_ENCRYPTED_SECRETS = "true";

  const secret = "csid-secret-value";
  const sealed = sealZatcaSecret(secret)!;
  assert.ok(sealed.startsWith("enc:v1:"));
  assert.equal(openZatcaSecret(sealed), secret);
  assert.equal(sealZatcaSecret(sealed), sealed, "التشفير المزدوج يجب ألا يحدث");
  assert.throws(() => openZatcaSecret(sealed.replace(/.$/, "A")), /.*/);
  assert.throws(() => openZatcaSecret("plaintext-secret"), /ZATCA_SECRET_NOT_ENCRYPTED/);
  process.env.ZATCA_REQUIRE_ENCRYPTED_SECRETS = "";

  // 2) CSR لا يعرض مفتاحه الخاص في استجابة API، بل يُخزَّن مشفّراً في Setting
  const csrRoute = await source("src/app/api/tenants/csr/route.ts");
  assert.ok(csrRoute.includes("storePendingPrivateKey"), "يجب حفظ المفتاح الخاص في الخادم");
  assert.ok(csrRoute.includes("const { privateKeyPem: _privateKeyPem, ...publicResult } = result"));
  assert.ok(!csrRoute.includes("return NextResponse.json(result)"), "لا يُعاد كائن CSR كاملاً");

  const onboarding = await source("src/app/api/zatca/onboarding/route.ts");
  assert.ok(onboarding.includes("takePendingPrivateKey"));
  assert.ok(!onboarding.includes("responseData.privateKey"), "لا يُقبل مفتاح خاص من بوابة ZATCA");

  const companiesPage = await source("src/app/(dashboard)/companies/page.tsx");
  assert.ok(!companiesPage.includes("csr.privateKeyPem"), "لا يُعرض المفتاح الخاص في الواجهة");

  // مُولّد CSR نفسه يبقى قادراً على إنتاج المفتاح للاستخدام الداخلي فقط
  const csr = generateCompanyCsr({
    country: "SA", organization: "شركة اختبار", organizationalUnit: "فرع",
    commonName: "DEVICE", uid: "300000000000003",
  });
  assert.ok(csr.csrPem.includes("BEGIN CERTIFICATE REQUEST"));
  assert.ok(csr.privateKeyPem.includes("BEGIN EC PRIVATE KEY"));

  // 3) التخليص لا يعيد إرسال طلب داخلي يفتقد Origin فيمنعه فحص CSRF
  const clearance = await source("src/app/api/zatca/clearance/route.ts");
  const reporting = await source("src/app/api/zatca/reporting/route.ts");
  assert.ok(!clearance.includes("fetch("));
  assert.ok(!clearance.includes("new URL("));
  assert.ok(clearance.includes("submitInvoiceToZatca"));
  assert.ok(reporting.includes("submitInvoiceToZatca"));

  // 4) حسابات الـ seed لا تتشارك كلمة مرور واحدة
  const seed = await source("prisma/seed.ts");
  assert.ok(seed.includes("SEED_ACCOUNTANT_PASSWORD"));
  assert.ok(seed.includes("SEED_CASHIER_PASSWORD"));
  assert.ok(!/const passwordHash = await bcrypt\.hash\(seedPassword/.test(seed));
  assert.ok(seed.includes("SEED_PASSWORDS_NOT_DISTINCT"));

  // 5) ترقيم المستندات ذري وعلى مستوى الشركة (لا يتصادم بين الفروع)
  const sequence = await source("src/lib/sequence.ts");
  assert.ok(sequence.includes("pg_advisory_xact_lock"));
  for (const file of [
    "src/app/api/quotations/route.ts",
    "src/app/api/sales-orders/route.ts",
    "src/app/api/quotations/[id]/convert/route.ts",
  ]) {
    const code = await source(file);
    assert.ok(!code.includes("count + 1"), `${file}: لا يُسمح بالترقيم عبر count + 1`);
    assert.ok(code.includes("documentNumber(tx"), `${file}: يجب توليد الرقم داخل المعاملة`);
  }
  const invoiceCode = await source("src/lib/zatca/index.ts");
  assert.ok(!invoiceCode.includes("INV-${now.date.slice(0, 4)}-${String(icv)"));
  assert.ok(!invoiceCode.includes("JE-${now.date.slice(0, 4)}-${String(icv)"));
  const journalRoute = await source("src/app/api/accounting/journal/route.ts");
  assert.ok(!journalRoute.includes("String(count + 1)"));

  // 6) استجابة بوابة ZATCA تُطهَّر قبل التخزين والإرسال للمتصفح
  const rawBody = JSON.stringify({
    csid: "csid-secret-must-not-leak",
    secret: "secret-must-not-leak",
    code: "ACK-001",
    message: "تم الاستلام",
  });
  const sanitized = publicZatcaResult({ ok: true, status: 200, body: rawBody, accepted: true });
  const serialized = JSON.stringify(sanitized);
  assert.ok(!serialized.includes("csid-secret-must-not-leak"));
  assert.ok(!serialized.includes("secret-must-not-leak"));
  assert.equal(sanitized.code, "ACK-001");
  assert.equal(sanitized.message, "تم الاستلام");
  assert.equal(sanitized.accepted, true);
  const submitCode = await source("src/lib/zatca/submit.ts");
  assert.ok(submitCode.includes("publicZatcaResult(result)"));
  assert.ok(!submitCode.includes("responseBody: result.body"));
  assert.ok(!submitCode.includes("result.body.slice"));

  // 7) مفتاح منع التكرار مُقيَّد باسم العملية: نفس القيمة لا تُعيد نتيجة مسار آخر
  assert.equal(
    scopedIdempotencyKey("invoice.create", "same-key"),
    "invoice.create:same-key",
  );
  assert.notEqual(
    scopedIdempotencyKey("invoice.create", "same-key"),
    scopedIdempotencyKey("voucher.create", "same-key"),
  );
  for (const [file, operation] of [
    ["src/app/api/invoices/route.ts", "invoice.create"],
    ["src/app/api/accounting/vouchers/route.ts", "voucher.create"],
    ["src/app/api/quotations/[id]/convert/route.ts", "quotation.convert"],
    ["src/app/api/sales-orders/[id]/invoice/route.ts", "order.invoice"],
  ]) {
    const code = await source(file);
    assert.ok(code.includes(`"${operation}"`), `${file}: يجب تمرير اسم العملية`);
  }

  console.log("✅ ZATCA secrets / CSR custody / CSRF / seed / atomic numbering / redaction / idempotency scope: OK");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
