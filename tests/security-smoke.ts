import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { openZatcaSecret, sealZatcaSecret } from "../src/lib/zatca/secrets";
import { generateCompanyCsr } from "../src/lib/zatca/csr";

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

  console.log("✅ ZATCA secret encryption / CSR key custody / CSRF / seed isolation: OK");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
