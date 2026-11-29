import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BASE_CURRENCY,
  EXCHANGE_RATE_LIMITS,
  convertToSar,
  dateKeyOf,
  fxDocumentFields,
  isDateKey,
  normalizeCurrency,
  resolveFixedRate,
} from "../src/lib/exchange-rates";
import { HttpError } from "../src/lib/errors";
import { DEFAULT_CAPABILITIES } from "../src/lib/capabilities";

function source(path: string): string {
  return readFileSync(path, "utf8");
}

function main() {
  // عملة الأساس ثابتة ولا يمكن تعديلها.
  assert.equal(BASE_CURRENCY, "SAR");
  assert.equal(normalizeCurrency(" usd "), "USD");
  assert.equal(normalizeCurrency("sar"), "SAR");
  assert.equal(normalizeCurrency("US"), null);
  assert.equal(normalizeCurrency("USD1"), null);
  assert.equal(normalizeCurrency(123), null);
  assert.equal(isDateKey("2026-11-29"), true);
  assert.equal(isDateKey("2026-02-30"), false);
  assert.equal(isDateKey("29-11-2026"), false);
  assert.equal(dateKeyOf(new Date("2026-11-29T13:45:00Z")), "2026-11-29");
  assert.equal(dateKeyOf("2026-11-29"), "2026-11-29");

  // أحدث سعر ساري بتاريخ المستند؛ الأسعار الموقوفة لا تُستخدم.
  const rows = [
    { currency: "USD", rateToSar: "3.750000", effectiveDate: "2026-01-01", source: "قرار إدارة", isActive: true },
    { currency: "USD", rateToSar: "3.800000", effectiveDate: "2026-06-01", source: "قرار إدارة", isActive: true },
    { currency: "USD", rateToSar: "3.900000", effectiveDate: "2026-10-01", source: "قرار إدارة", isActive: false },
    { currency: "EUR", rateToSar: "4.100000", effectiveDate: "2026-01-01", source: "قرار إدارة", isActive: true },
  ];
  const usd = resolveFixedRate(rows, "usd", "2026-11-29");
  assert.equal(usd.currency, "USD");
  assert.equal(usd.isForeign, true);
  assert.equal(usd.rateToSar, 3.8);
  assert.equal(usd.effectiveDate, "2026-06-01");
  assert.equal(usd.source, "قرار إدارة");
  assert.equal(resolveFixedRate(rows, "USD", "2026-03-01").rateToSar, 3.75);
  assert.equal(resolveFixedRate(rows, "SAR", "2026-11-29").rateToSar, 1);
  assert.equal(resolveFixedRate(rows, "SAR", "2026-11-29").isForeign, false);

  // لا سعر مُثبَّت = لا تحويل؛ لا يُخترع سعر بديل.
  assert.throws(() => resolveFixedRate(rows, "GBP", "2026-11-29"), (error: unknown) =>
    error instanceof HttpError && error.code === "EXCHANGE_RATE_NOT_CONFIGURED",
  );
  assert.throws(() => resolveFixedRate(rows, "USD", "2025-01-01"), (error: unknown) =>
    error instanceof HttpError && error.code === "EXCHANGE_RATE_NOT_CONFIGURED",
  );
  assert.throws(() => resolveFixedRate(rows, "??", "2026-11-29"), (error: unknown) =>
    error instanceof HttpError && error.code === "CURRENCY_INVALID",
  );
  assert.throws(
    () => resolveFixedRate([{ currency: "USD", rateToSar: "0", effectiveDate: "2026-01-01", source: "x" }], "USD", "2026-11-29"),
    (error: unknown) => error instanceof HttpError && error.code === "EXCHANGE_RATE_INVALID",
  );
  assert.throws(
    () => resolveFixedRate([{ currency: "USD", rateToSar: "3.75", effectiveDate: "2026-01-01", source: "  " }], "USD", "2026-11-29"),
    (error: unknown) => error instanceof HttpError && error.code === "EXCHANGE_RATE_INVALID",
  );

  // تحويل صريح بمعدل مُثبَّت مع تقريب لفاصلتين.
  assert.equal(convertToSar(100, 3.75), 375);
  assert.equal(convertToSar(33.33, 3.75), 124.99);
  assert.equal(convertToSar(10.005, 1), 10.01);
  assert.throws(() => convertToSar(100, 0), (error: unknown) =>
    error instanceof HttpError && error.code === "FX_AMOUNT_INVALID",
  );

  const fields = fxDocumentFields(usd, 1234.567);
  assert.equal(fields.documentCurrency, "USD");
  assert.equal(fields.fxRateToSar, 3.8);
  assert.equal(fields.fxEffectiveDate?.toISOString(), "2026-06-01T00:00:00.000Z");
  assert.equal(fields.fxSource, "قرار إدارة");
  assert.equal(fields.documentTotal, 1234.57);

  // لا تُخترع أسعار: الحدود واضحة والمصدر إلزامي.
  assert.equal(EXCHANGE_RATE_LIMITS.minRate, 0.000001);
  assert.equal(EXCHANGE_RATE_LIMITS.maxRate, 1_000_000);

  // صلاحية إدارة الأسعار ليست صلاحية عامة؛ لا تُمنح تلقائياً للمصفوفات المخصصة.
  assert.equal(DEFAULT_CAPABILITIES.ADMIN["settings.manage"], true);
  assert.equal(DEFAULT_CAPABILITIES.ACCOUNTANT["settings.manage"], false);
  assert.equal(DEFAULT_CAPABILITIES.CASHIER["settings.manage"], false);

  // العميل لا يرسل سعراً أو مصدراً؛ الخادم وحده يحلّ السعر المُثبَّت.
  const invoiceValidator = source("src/validators/invoice.ts");
  assert.match(invoiceValidator, /currency:/);
  assert.match(invoiceValidator, /rateDate:/);
  assert.doesNotMatch(invoiceValidator, /rateToSar/);
  assert.doesNotMatch(invoiceValidator, /fxSource/);
  const documentValidator = source("src/validators/document.ts");
  assert.doesNotMatch(documentValidator, /rateToSar/);
  assert.doesNotMatch(documentValidator, /fxSource/);

  // ZATCA والقيد يظلان بالريال في كل الحالات.
  const zatca = source("src/lib/zatca/index.ts");
  assert.match(zatca, /currency: BASE_CURRENCY/);
  assert.match(zatca, /convertToSar\(Number\(line\.unitPrice\)/);
  const ubl = source("src/lib/zatca/ubl.ts");
  assert.match(ubl, /currencyID="SAR"/);
  const invoicesRoute = source("src/app/api/invoices/route.ts");
  assert.match(invoicesRoute, /resolveDocumentCurrency/);
  assert.doesNotMatch(invoicesRoute, /parsed\.data\.rateToSar/);
  const orderRoute = source("src/app/api/sales-orders/[id]/invoice/route.ts");
  assert.match(orderRoute, /order\.fxRateToSar/);

  // لا حذف للأسعار؛ الإيقاف فقط، مع تدقيق idempotency.
  const ratesRoute = source("src/app/api/exchange-rates/route.ts");
  assert.match(ratesRoute, /requireAuth\(undefined, \{ capability: "settings\.manage" \}\)/);
  assert.match(ratesRoute, /"exchangeRate\.set"/);
  assert.match(ratesRoute, /"exchangeRate\.deactivate"/);
  assert.match(ratesRoute, /EXCHANGE_RATE_BASE_IMMUTABLE/);
  assert.doesNotMatch(ratesRoute, /export async function DELETE/);
  assert.match(ratesRoute, /logRequestEvent/);

  const schema = source("prisma/schema.prisma");
  assert.match(schema, /model ExchangeRate/);
  assert.match(schema, /@@unique\(\[tenantId, currency, effectiveDate\]\)/);
  assert.match(schema, /documentCurrency/);
  assert.match(schema, /fxRateToSar/);

  const form = source("src/components/documents/DocumentForm.tsx");
  assert.match(form, /\/api\/exchange-rates\?date=/);
  assert.match(form, /المعادل بالريال/);
  // العميل يقرأ السعر للعرض فقط؛ لا يرسله أو يرسل مصدره في payload المستند.
  assert.match(form, /rateToSar: string \| number/);
  assert.doesNotMatch(form, /rateToSar: Number/);
  assert.doesNotMatch(form, /fxSource:/);

  const docSheet = source("src/components/documents/DocumentSheet.tsx");
  assert.match(docSheet, /currencyNote/);
  assert.match(docSheet, /fxRateToSar/);

  const nav = source("src/components/layout/SidebarNav.tsx");
  assert.match(nav, /\/settings\/exchange-rates/);
  assert.match(nav, /capability: "settings\.manage"/);

  console.log("currency-smoke: OK");
}

void main();
