import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import {
  convertToSar,
  fxDocumentFields,
  resolveDocumentCurrency,
} from "../src/lib/exchange-rates";
import { HttpError } from "../src/lib/errors";
import { issueInvoice } from "../src/lib/zatca";

const prisma = new PrismaClient();

async function expectHttp(promise: Promise<unknown>, status: number, code: string) {
  let thrown: unknown;
  try {
    await promise;
  } catch (error) {
    thrown = error;
  }
  assert.ok(thrown instanceof HttpError, `كان متوقعاً HttpError لكن النتيجة: ${String(thrown)}`);
  assert.equal(thrown.status, status);
  assert.equal(thrown.code, code);
}

async function main() {
  const tenant = await prisma.tenant.findFirstOrThrow({ where: { vatNumber: "300000000000003" } });
  const branch = await prisma.branch.findFirstOrThrow({ where: { tenantId: tenant.id, code: "MAIN" } });
  const product = await prisma.product.findFirstOrThrow({ where: { tenantId: tenant.id, sku: "SUB-4-2HP" } });
  const user = await prisma.user.findFirstOrThrow({ where: { tenantId: tenant.id, isActive: true } });
  const stamp = Date.now().toString(36);
  const rateDate = "2026-11-20";

  // ---------- تثبيت سعر صريح بمصدره ----------
  await prisma.exchangeRate.deleteMany({ where: { tenantId: tenant.id, currency: "USD" } });
  const rate = await prisma.exchangeRate.create({
    data: {
      tenantId: tenant.id,
      currency: "USD",
      rateToSar: 3.75,
      effectiveDate: new Date(`${rateDate}T00:00:00Z`),
      source: `قرار إدارة اختبار ${stamp}`,
      note: `اختبار الدفعة 5 ${stamp}`,
      isActive: true,
      createdById: user.id,
    },
  });

  // السعر يُحل داخل المعاملة من الخادم فقط.
  const resolved = await prisma.$transaction((tx) =>
    resolveDocumentCurrency(tx, tenant.id, "usd", "2026-11-29"),
  );
  assert.equal(resolved.currency, "USD");
  assert.equal(resolved.rateToSar, 3.75);
  assert.equal(resolved.effectiveDate, rateDate);
  assert.equal(resolved.source, `قرار إدارة اختبار ${stamp}`);
  assert.equal(resolved.isForeign, true);
  assert.equal((await prisma.$transaction((tx) => resolveDocumentCurrency(tx, tenant.id, "SAR", "2026-11-29"))).rateToSar, 1);
  await expectHttp(
    prisma.$transaction((tx) => resolveDocumentCurrency(tx, tenant.id, "EUR", "2026-11-29")),
    422,
    "EXCHANGE_RATE_NOT_CONFIGURED",
  );

  // لا تُستخدم أسعار سابقة لتاريخ لاحق إن لم يكن هناك سعر ساري.
  await prisma.exchangeRate.deleteMany({ where: { tenantId: tenant.id, currency: "GBP" } });
  await prisma.exchangeRate.create({
    data: {
      tenantId: tenant.id, currency: "GBP", rateToSar: 4.7,
      effectiveDate: new Date("2026-12-01T00:00:00Z"), source: `قرار إدارة ${stamp}`, createdById: user.id,
    },
  });
  await expectHttp(
    prisma.$transaction((tx) => resolveDocumentCurrency(tx, tenant.id, "GBP", "2026-11-29")),
    422,
    "EXCHANGE_RATE_NOT_CONFIGURED",
  );

  // ---------- فاتورة مباشرة بعملة عرض أجنبية ----------
  // سعر الصنف بالدولار: 20 USD + ضريبة 15% = 23 USD ⇒ 86.25 ريال بالسعر المُثبَّت.
  const result = await issueInvoice({
    tenantId: tenant.id,
    branchId: branch.id,
    type: "SIMPLIFIED",
    paymentMethod: "CASH",
    lines: [{
      productId: product.id,
      name: product.nameAr ?? product.name,
      code: product.barcode,
      quantity: 1,
      unitPrice: 20,
      taxRate: 0.15,
    }],
    fx: {
      currency: "USD",
      rateToSar: 3.75,
      effectiveDate: rateDate,
      source: `قرار إدارة اختبار ${stamp}`,
      documentTotal: 23,
    },
  });

  const invoice = await prisma.invoice.findUniqueOrThrow({
    where: { id: result.invoiceId },
    include: { lines: true, journalEntry: { include: { lines: true } } },
  });

  // القيد وZATCA بالريال، والعملة الأصلية محفوظة للعرض فقط.
  assert.equal(invoice.currency, "SAR");
  assert.equal(invoice.documentCurrency, "USD");
  assert.equal(Number(invoice.fxRateToSar), 3.75);
  assert.equal(Number(invoice.documentTotal), 23);
  assert.equal(invoice.fxSource, `قرار إدارة اختبار ${stamp}`);
  assert.equal(invoice.fxEffectiveDate?.toISOString(), `${rateDate}T00:00:00.000Z`);
  assert.equal(Number(invoice.totalIncludingVat), 86.25);
  assert.equal(Number(invoice.vatAmount), 11.25);
  assert.equal(Number(invoice.lines[0].unitPrice), 75); // 20 × 3.75
  assert.match(invoice.xmlContent ?? "", /currencyID="SAR"/);
  assert.ok(!(invoice.xmlContent ?? "").includes('currencyID="USD"'), "UBL يجب أن يظل بالريال");
  assert.ok(invoice.journalEntry, "يجب إنشاء قيد آلي");
  for (const line of invoice.journalEntry.lines) {
    assert.equal(Number(line.debit) >= 0, true);
    assert.ok(Number(line.debit) + Number(line.credit) > 0);
  }
  const journalTotal = invoice.journalEntry.lines.reduce((s, l) => s + Number(l.debit), 0);
  assert.equal(journalTotal, 86.25, "القيد يجب أن يكون بالريال لا بالدولار");
  console.log("✅ فاتورة USD: القيد وUBL بالريال، الإجمالي", Number(invoice.totalIncludingVat));

  // نتيجة issueInvoice تُعيد عملة العرض للواجهة دون تغيير القيد.
  assert.equal(result.documentCurrency, "USD");
  assert.equal(result.documentTotal, 23);
  assert.equal(result.fxRateToSar, 3.75);

  // ---------- لقطة المستند لا تتغير بتعديل السعر لاحقاً ----------
  await prisma.exchangeRate.update({ where: { id: rate.id }, data: { rateToSar: 5.0 } });
  const after = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
  assert.equal(Number(after.fxRateToSar), 3.75, "السعر المُثبَّت في المستند لا يتغير بعد الإصدار");
  assert.equal(Number(after.totalIncludingVat), 86.25);

  // سعر جديد بتاريخ سابق لا يُعيد كتابة المستندات السابقة؛ يُستخدم فقط بتاريخه.
  await prisma.exchangeRate.create({
    data: {
      tenantId: tenant.id, currency: "USD", rateToSar: 3.5,
      effectiveDate: new Date("2026-11-01T00:00:00Z"), source: `قرار إدارة قديم ${stamp}`, createdById: user.id,
    },
  });
  const asOfOld = await prisma.$transaction((tx) => resolveDocumentCurrency(tx, tenant.id, "USD", "2026-11-15"));
  assert.equal(asOfOld.rateToSar, 3.5);
  const asOfNew = await prisma.$transaction((tx) => resolveDocumentCurrency(tx, tenant.id, "USD", "2026-11-29"));
  assert.equal(asOfNew.rateToSar, 5.0);
  assert.equal(Number((await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).fxRateToSar), 3.75);

  // ---------- تحويل صريح، بلا سعر وهمي ----------
  assert.equal(convertToSar(23, 3.75), 86.25);
  assert.equal(convertToSar(0, 3.75), 0);
  const fields = fxDocumentFields(asOfNew, 100);
  assert.equal(fields.documentCurrency, "USD");
  assert.equal(fields.fxRateToSar, 5.0);

  // إيقاف كل الأسعار يمنع المستندات الجديدة دون مسح الأسعار أو تعديل المستندات القديمة.
  await prisma.exchangeRate.updateMany({ where: { tenantId: tenant.id, currency: "USD" }, data: { isActive: false } });
  await expectHttp(
    prisma.$transaction((tx) => resolveDocumentCurrency(tx, tenant.id, "USD", "2026-11-29")),
    422,
    "EXCHANGE_RATE_NOT_CONFIGURED",
  );

  // تنظيف بيانات الاختبار.
  await prisma.exchangeRate.deleteMany({ where: { tenantId: tenant.id, source: { contains: stamp } } });
  console.log("✅ currency-integration: OK");
  console.log("\n🎉 اختبار تكامل العملات نجح");
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
