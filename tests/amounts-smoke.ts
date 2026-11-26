import assert from "node:assert/strict";
import { calculateInvoiceLineAmounts } from "../src/lib/zatca/amounts";

function check(actual: number, expected: number, label: string) {
  assert.equal(actual, expected, `${label}: ${actual} ≠ ${expected}`);
}

function main() {
  // سعر صافي: الخصم يُطرح قبل حساب الضريبة
  const exclusive = calculateInvoiceLineAmounts({
    quantity: 1, unitPrice: 100, taxRate: 0.15, discountAmount: 10, pricesIncludeVat: false,
  });
  check(exclusive.net, 90, "صافي سعر غير شامل");
  check(exclusive.taxAmount, 13.5, "ضريبة سعر غير شامل");
  check(exclusive.lineTotal, 103.5, "إجمالي سعر غير شامل");

  // سعر شامل بلا خصم: 115 = 100 صافي + 15 ضريبة
  const inclusive = calculateInvoiceLineAmounts({
    quantity: 1, unitPrice: 115, taxRate: 0.15, pricesIncludeVat: true,
  });
  check(inclusive.net, 100, "صافي سعر شامل");
  check(inclusive.taxAmount, 15, "ضريبة سعر شامل");
  check(inclusive.lineTotal, 115, "إجمالي سعر شامل");

  // الخصم على سعر شامل يُطرح من المبلغ الشامل أولاً — وهنا كان الخطأ:
  // السابق كان يطرح 10 من الأساس 100 ويُبقي الضريبة 15، فينتج صافي 90 وضريبة 15.
  const discounted = calculateInvoiceLineAmounts({
    quantity: 1, unitPrice: 115, taxRate: 0.15, discountAmount: 10, pricesIncludeVat: true,
  });
  check(discounted.net, 91.3, "صافي بعد خصم شامل");
  check(discounted.taxAmount, 13.7, "ضريبة بعد خصم شامل");
  check(discounted.lineTotal, 105, "إجمالي بعد خصم شامل");
  check(discounted.unitPrice, 91.3, "سعر الوحدة الصافي المخزّن");

  // كميات متعددة مع خصم شامل
  const multi = calculateInvoiceLineAmounts({
    quantity: 2, unitPrice: 100, taxRate: 0.15, discountAmount: 20, pricesIncludeVat: true,
  });
  check(multi.net, 156.52, "صافي كمية متعددة");
  check(multi.taxAmount, 23.48, "ضريبة كمية متعددة");
  check(multi.lineTotal, 180, "إجمالي كمية متعددة");

  // الخصم السالب لا يزيد المبلغ
  const negative = calculateInvoiceLineAmounts({
    quantity: 1, unitPrice: 115, taxRate: 0.15, discountAmount: -10, pricesIncludeVat: true,
  });
  check(negative.discountAmount, 10, "خصم سالب يُحوَّل إلى موجب");
  check(negative.lineTotal, 105, "إجمالي الخصم السالب");

  // تطابق المجموع: صافي + ضريبة = المبلغ المستحق في كل حالة
  for (const line of [exclusive, inclusive, discounted, multi, negative]) {
    check(Math.round((line.net + line.taxAmount) * 100) / 100, line.lineTotal, "توازن السطر");
  }

  console.log("✅ Invoice VAT/discount math (inclusive + exclusive): OK");
}

main();
