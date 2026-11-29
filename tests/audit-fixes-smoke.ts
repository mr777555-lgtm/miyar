import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createInvoiceSchema } from "../src/validators/invoice";
import { createQuotationSchema, createSalesOrderSchema } from "../src/validators/document";
import { calculateDocument } from "../src/lib/documents";
import { findStockShortage } from "../src/lib/stock";

const root = path.resolve(__dirname, "..");
const source = (relative: string) => readFile(path.join(root, relative), "utf8");

const customerId = "b730e66c-3612-492a-9d1c-633aa1119b47";
const line = { itemName: "صنف", name: "صنف", quantity: 1, unitPrice: 100 };
const quotation = { customerId, issueDate: "2026-01-01", validUntil: "2026-01-31", lines: [line] };

async function main() {
  // === فحوصات سلوكية فعلية ===
  // 1) تواريخ تقويمية صالحة وترتيب زمني، لا Invalid Date ولا تحويل صامت.
  assert.equal(createQuotationSchema.safeParse(quotation).success, true);
  assert.equal(createQuotationSchema.safeParse({ ...quotation, issueDate: "2026-02-30" }).success, false);
  assert.equal(createQuotationSchema.safeParse({ ...quotation, issueDate: "garbage" }).success, false);
  assert.equal(createQuotationSchema.safeParse({ ...quotation, validUntil: "2025-12-31" }).success, false);
  assert.equal(
    createSalesOrderSchema.safeParse({ customerId, orderDate: "2026-01-01", deliveryDate: "2025-12-01", lines: [line] }).success,
    false,
  );

  // 2) سقف عدد السطور لكل المستندات.
  const many = Array.from({ length: 201 }, () => line);
  assert.equal(createQuotationSchema.safeParse({ ...quotation, lines: many }).success, false);
  assert.equal(createInvoiceSchema.safeParse({ type: "SIMPLIFIED", paymentMethod: "CASH", lines: many }).success, false);
  // إشعارات الدائن/المدين لم يُنفَّذ مسارها العكسي؛ قبولها يزيّف الإيراد والUBL.
  assert.equal(createInvoiceSchema.safeParse({ type: "SIMPLIFIED_CREDIT_NOTE", paymentMethod: "CASH", lines: [line] }).success, false);
  assert.equal(createInvoiceSchema.safeParse({
    type: "SIMPLIFIED", paymentMethod: "CASH", lines: [{ ...line, quantity: Infinity }],
  }).success, false);

  // 3) الخصم لا ينتج صافياً أو ضريبة سالبة.
  const calc = calculateDocument([{ ...line, discountAmount: 500, taxRate: 0.15 }], 0.15);
  assert.equal(calc.lines[0]!.discountAmount, 100);
  assert.equal(calc.lines[0]!.taxAmount, 0);
  assert.equal(calc.lines[0]!.lineTotal, 0);
  assert.equal(calc.total, 0);

  // 4) تكرار الصنف في أكثر من سطر يُجمَّع قبل فحص الرصيد.
  const shortage = findStockShortage(
    [{ productId: "p", quantity: 6 }, { productId: "p", quantity: 6 }],
    [{ id: "s", productId: "p", quantity: 10, reserved: 0 }],
    false,
  );
  assert.deepEqual(shortage, { productId: "p", available: 10, requested: 12 });

  // === ثوابت ثابتة (static guards): لا تُختبر سلوكاً في Node ===
  // service worker لا يعمل في بيئة الاختبار، فيُتحقق من وجود المستمع ورسالته.
  const sw = await source("public/sw.js");
  assert.ok(sw.includes('addEventListener("sync"'), "مستمع sync مفقود");
  assert.ok(sw.includes('miyaar:sync-queue'), "رسالة إعادة المزامنة مفقودة");

  // أعلى رقم مستند يُقرأ بـ findFirst تحت القفل لا بمسح كل المستندات.
  const sequence = await source("src/lib/sequence.ts");
  assert.ok(sequence.includes("orderBy: { number: \"desc\" }") || sequence.includes("orderBy: { invoiceNumber: \"desc\" }"));
  assert.ok(!sequence.includes("numbers = (await tx.quotation.findMany"));

  // صفحة التقارير تطلب أسماء الأصناف الخمسة فقط.
  const reports = await source("src/app/(dashboard)/reports/page.tsx");
  assert.ok(reports.includes("id: { in: productIds }"));

  // لا استيرادات ميتة في Python بعد التنظيف.
  const engine = await source("pump-sizing/sizing_engine.py");
  const engineTest = await source("pump-sizing/test_engine.py");
  assert.ok(!/^import re$/m.test(engine));
  assert.ok(!/^import re$/m.test(engineTest));
  assert.ok(!engine.includes("KeepTogether, PageBreak"));

  // لا ادعاء اعتماد رسمي، ولا ثقة بترويسة XFF في النشر المباشر.
  const readme = await source("README.md");
  assert.match(readme, /جاهزية للاختبار — غير معتمد رسمياً/);
  const envExample = await source(".env.example");
  assert.match(envExample, /TRUST_PROXY_HOPS="0"/);
  const gateway = await source("src/lib/payments/gateway.ts");
  assert.ok(!gateway.includes("PAYMENT_WEBHOOK_SECRET || process.env.NEXTAUTH_SECRET"));

  console.log("✅ Audit fixes: سلوك (تواريخ/خصم/سقف/رصيد) + ثوابت ثابتة (sync/تسلسل/تقارير/Python/امتثال/proxy)");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
