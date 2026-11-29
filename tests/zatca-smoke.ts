import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import assert from "node:assert/strict";
import { decodeTLV, formatAmount, generateInvoiceQRBase64 } from "../src/lib/zatca/tlv";
import { buildInvoiceXml } from "../src/lib/zatca/ubl";
import { computeInvoiceHash, FIRST_INVOICE_HASH } from "../src/lib/zatca/hash";
import { signInvoiceXml } from "../src/lib/zatca/sign";
import { chainChecks, sellerChecks } from "../src/lib/zatca/preflight";
import { generateCompanyCsr } from "../src/lib/zatca/csr";

const qr = generateInvoiceQRBase64({
  sellerName: "شركة التجارة التجريبية",
  vatNumber: "300000000000003",
  timestamp: "2026-11-17T10:30:00+03:00",
  total: 115,
  vatAmount: 15,
});

const decoded = decodeTLV(Buffer.from(qr, "base64"));
assert.deepEqual(decoded.map((f) => f.tag), [1, 2, 3, 4, 5]);
assert.equal(decoded[3].value, "115.00");
assert.equal(decoded[4].value, "15.00");
assert.equal(formatAmount(1.005), "1.01");
console.log("✅ TLV/QR:", decoded.map((f) => `${f.tag}=${f.value}`).join(" | "));

const xml = buildInvoiceXml({
  invoiceNumber: "INV-2026-00001",
  uuid: "3f9a1c2e-7b4d-4a8f-9c1e-2d3f4a5b6c7d",
  icv: 1,
  issueDate: "2026-11-17",
  issueTime: "10:30:00",
  type: "SIMPLIFIED",
  seller: {
    name: "شركة التجارة التجريبية",
    vatNumber: "300000000000003",
    address: "الرياض",
    city: "الرياض",
  },
  buyer: null,
  lines: [{
    name: "قهوة",
    code: "COFF-001",
    quantity: 1,
    unitPrice: 100,
    taxRate: 0.15,
    taxAmount: 15,
    lineTotal: 115,
  }],
  subtotal: 100,
  totalExcludingVat: 100,
  vatAmount: 15,
  totalIncludingVat: 115,
  qrBase64: qr,
});

const hash1 = computeInvoiceHash(xml);
const hash2 = computeInvoiceHash(xml);
assert.equal(hash1, hash2);
assert.match(hash1, /^[A-Za-z0-9+/]{43}=$/); // SHA-256 → 44 chars base64
assert.ok(xml.includes('name="020"'));
assert.match(xml, /<cbc:InvoiceTypeCode name="020" listID="UNCL1001">389<\/cbc:InvoiceTypeCode>/);
console.log("✅ XML/Hash:", hash1);

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const signed = signInvoiceXml(xml, privateKey.export({ type: "pkcs8", format: "pem" }).toString());
assert.ok(signed.signedXml.includes("ds:Signature"));
assert.ok(signed.signedXml.includes("</Invoice>"));
console.log("✅ Digital signature: OK");

// فحص سلامة سلسلة التجزئة وبيانات البائع (جاهزية ZATCA)
const goodChain = chainChecks([
  { icv: 1, invoiceHash: "H1", previousHash: FIRST_INVOICE_HASH },
  { icv: 2, invoiceHash: "H2", previousHash: "H1" },
], FIRST_INVOICE_HASH);
assert.ok(goodChain.every((c) => c.status === "pass"), "السلسلة السليمة يجب أن تمر");

const brokenChain = chainChecks([
  { icv: 1, invoiceHash: "H1", previousHash: FIRST_INVOICE_HASH },
  { icv: 3, invoiceHash: "H3", previousHash: "HX" },
], FIRST_INVOICE_HASH);
assert.ok(brokenChain.some((c) => c.status === "fail"), "فجوة ICV أو قطع السلسلة يجب كشفه");

const multiRateXml = buildInvoiceXml({
  invoiceNumber: "INV-2026-00002",
  uuid: "4f9a1c2e-7b4d-4a8f-9c1e-2d3f4a5b6c7d",
  icv: 2,
  issueDate: "2026-11-18",
  issueTime: "11:00:00",
  type: "SIMPLIFIED",
  seller: {
    name: "شركة التجارة التجريبية",
    vatNumber: "300000000000003",
    address: "الرياض",
    city: "الرياض",
  },
  buyer: null,
  lines: [
    { name: "صنف ضريبة كاملة", quantity: 1, unitPrice: 100, taxRate: 0.15, taxAmount: 15, lineTotal: 115 },
    { name: "صنف ضريبة مخفضة", quantity: 1, unitPrice: 20, taxRate: 0.05, taxAmount: 1, lineTotal: 21 },
  ],
  subtotal: 120,
  totalExcludingVat: 120,
  vatAmount: 16,
  totalIncludingVat: 136,
  qrBase64: qr,
});
assert.equal((multiRateXml.match(/<cac:TaxSubtotal>/g) ?? []).length, 2);
assert.ok(multiRateXml.includes("<cbc:Percent>15</cbc:Percent>"));
assert.ok(multiRateXml.includes("<cbc:Percent>5</cbc:Percent>"));
console.log("✅ UBL: TaxSubtotal متعدد المعدلات");

const badSeller = sellerChecks({
  vatNumber: "123", crNumber: null, address: "قصير", city: null, region: null, country: "SA",
});
assert.ok(badSeller.some((c) => c.status === "fail"), "عنوان ناقص ورقم ضريبي خاطئ يجب رفضهما");
console.log("✅ ZATCA preflight: السلسلة والبيانات تُفحص بشكل صحيح");

// CSR محلي من بيانات الشركة — توقيع PKCS#10 صالح وحقول ZATCA الأساسية
const csr = generateCompanyCsr(
  {
    country: "SA",
    organization: "شركة مِعْيار لخدمات الآبار",
    organizationalUnit: "الفرع الرئيسي",
    commonName: "POS-MAIN-01",
    serialNumber: "1010123456",
    uid: "300000000000003",
  },
  { environment: "sandbox", curve: "secp256k1" },
);
assert.ok(csr.csrPem.startsWith("-----BEGIN CERTIFICATE REQUEST-----"));
assert.equal(csr.subject.UID, "300000000000003");
assert.equal(csr.subject.serialNumber, "1010123456");
assert.ok(csr.fields.some((f) => f.key === "C" && f.value === "SA"));
assert.equal(csr.certificateTemplateName, "TSTZATCA-Code-Signing");
assert.ok(csr.warnings.length >= 2, "تحذيرات المنحنى والقالب إلزامية");

function readTlv(buf: Buffer, offset: number) {
  const tag = buf[offset];
  let i = offset + 1;
  let len = buf[i++];
  if (len & 0x80) {
    const count = len & 0x7f;
    len = 0;
    for (let j = 0; j < count; j += 1) len = len * 256 + buf[i++];
  }
  return { tag, content: buf.subarray(i, i + len), next: i + len };
}

const csrDer = Buffer.from(
  csr.csrPem.replace(/-----[^-]+-----/g, "").replace(/\s/g, ""),
  "base64",
);
const csrOuter = readTlv(csrDer, 0);
const criTlv = readTlv(csrOuter.content, 0);
const algTlv = readTlv(csrOuter.content, criTlv.next);
const sigTlv = readTlv(csrOuter.content, algTlv.next);
assert.equal(algTlv.tag, 0x30);
assert.equal(sigTlv.tag, 0x03);
const validSignature = verify(
  "sha256",
  csrOuter.content.subarray(0, criTlv.next),
  { key: createPublicKey(csr.publicKeyPem), dsaEncoding: "der" },
  sigTlv.content.subarray(1),
);
assert.ok(validSignature, "توقيع CSR يجب أن يتحقق بالمفتاح العام");
console.log("✅ CSR: PKCS#10 موقّع + UID/CR/قالب الشركة");

console.log("\n🎉 جميع اختبارات المحرك نجحت");
