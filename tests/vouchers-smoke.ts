import assert from "node:assert/strict";
import {
  cashTotals,
  invoicePaymentAccountKind,
  parseCashDay,
  signedCashAmount,
  sumCashMovements,
} from "../src/lib/accounting/cash-statement";
import { accountKinds } from "../src/lib/accounting/voucher-accounts";
import {
  reverseLines,
  voucherJournalNumber,
  voucherLines,
  voucherNumber,
} from "../src/lib/accounting/voucher-math";
import { formatCurrency } from "../src/lib/utils";

function main() {
  assert.equal(voucherNumber("RECEIPT", 2026, 7), "RV-2026-00007");
  assert.equal(voucherNumber("PAYMENT", 2026, 42), "PV-2026-00042");
  assert.equal(voucherJournalNumber(2026, 3), "JV-2026-00003");

  const cash = "11111111-1111-4111-8111-111111111111";
  const supplier = "22222222-2222-4222-8222-222222222222";
  const base = {
    accountId: cash,
    counterAccountId: supplier,
    amount: 1250.5,
    partyName: "شركة الأفق",
    description: "دفعة مقدمة",
  };

  const receipt = voucherLines("RECEIPT", base);
  assert.equal(receipt.length, 2);
  assert.equal(receipt[0].accountId, cash);
  assert.equal(receipt[0].debit, 1250.5);
  assert.equal(receipt[0].credit, 0);
  assert.equal(receipt[1].accountId, supplier);
  assert.equal(receipt[1].debit, 0);
  assert.equal(receipt[1].credit, 1250.5);
  assert.ok(receipt[0].description?.includes("شركة الأفق"));
  assert.ok(receipt[0].description?.includes("دفعة مقدمة"));
  assert.equal(receipt.reduce((sum, line) => sum + line.debit, 0), receipt.reduce((sum, line) => sum + line.credit, 0));

  const payment = voucherLines("PAYMENT", base);
  assert.equal(payment[0].accountId, supplier);
  assert.equal(payment[0].debit, 1250.5);
  assert.equal(payment[1].accountId, cash);
  assert.equal(payment[1].credit, 1250.5);
  assert.equal(payment.reduce((sum, line) => sum + line.debit, 0), payment.reduce((sum, line) => sum + line.credit, 0));

  assert.throws(() => voucherLines("RECEIPT", { ...base, accountId: supplier }), /VOUCHER_SAME_ACCOUNT/);
  assert.throws(() => voucherLines("RECEIPT", { ...base, amount: 0 }), /VOUCHER_INVALID_AMOUNT/);
  assert.throws(() => voucherLines("PAYMENT", { ...base, amount: -1 }), /VOUCHER_INVALID_AMOUNT/);

  const reversal = reverseLines([
    { accountId: cash, debit: 1250.5, credit: 0, description: "قبض من شركة الأفق" },
    { accountId: supplier, debit: "0", credit: "1250.50", description: "تحصيل شركة الأفق" },
  ]);
  assert.equal(reversal[0].accountId, cash);
  assert.equal(reversal[0].debit, 0);
  assert.equal(reversal[0].credit, 1250.5);
  assert.equal(reversal[1].accountId, supplier);
  assert.equal(reversal[1].debit, 1250.5);
  assert.equal(reversal[1].credit, 0);
  assert.ok(reversal[0].description?.startsWith("عكس:"));
  assert.equal(
    reversal.reduce((sum, line) => sum + line.debit, 0),
    reversal.reduce((sum, line) => sum + line.credit, 0),
  );

  // يقبل القيم العشرية القادمة من Prisma Decimal
  const decimalReversal = reverseLines([
    { accountId: cash, debit: { toNumber: () => 10 }, credit: { toNumber: () => 0 } },
  ]);
  assert.equal(decimalReversal[0].debit, 0);
  assert.equal(decimalReversal[0].credit, 10);

  // تصنيف الحساب: العام 1100 يظهر في الصندوق والبنك معاً، و1120 بنك فقط
  assert.deepEqual(accountKinds({ code: "1100", nameAr: "النقدية والبنوك" }), ["CASH", "BANK"]);
  assert.deepEqual(accountKinds({ code: "1120", nameAr: "بنك الأهلي" }), ["BANK"]);
  assert.deepEqual(accountKinds({ code: "1101", nameAr: "الصندوق" }), ["CASH"]);

  // تصنيف مدفوعات الفاتورة لا يخمّن مصدر الوسائل غير المربوطة بحساب
  assert.equal(invoicePaymentAccountKind("CASH"), "CASH");
  assert.equal(invoicePaymentAccountKind("BANK_TRANSFER"), "BANK");
  assert.equal(invoicePaymentAccountKind("CARD"), null);
  assert.equal(invoicePaymentAccountKind("APPLE_PAY"), null);

  assert.equal(signedCashAmount("RECEIPT", 1250.5), 1250.5);
  assert.equal(signedCashAmount("PAYMENT", 1250.5), -1250.5);
  assert.equal(
    sumCashMovements([
      { direction: "IN", amount: 100 },
      { direction: "OUT", amount: 35.5 },
    ]),
    64.5,
  );
  assert.deepEqual(cashTotals(100, 250, 75), {
    opening: 100,
    inflow: 250,
    outflow: 75,
    net: 175,
    closing: 275,
  });

  // حدود يوم العمل بتوقيت الرياض (+03:00) لا بتوقيت UTC.
  const cashDayStart = parseCashDay("2026-11-23")!;
  const cashDayEnd = parseCashDay("2026-11-23", true)!;
  assert.equal(cashDayStart.toISOString(), "2026-11-22T21:00:00.000Z");
  assert.equal(cashDayEnd.toISOString(), "2026-11-23T20:59:59.999Z");
  assert.ok(new Date("2026-11-23T01:30:00+03:00") >= cashDayStart);
  assert.ok(new Date("2026-11-23T01:30:00+03:00") <= cashDayEnd);
  assert.throws(() => parseCashDay("23-11-2026"), /CASH_STATEMENT_INVALID_DATE/);
  assert.throws(() => parseCashDay("2026-02-30"), /CASH_STATEMENT_INVALID_DATE/);

  // العملة عربية لكن بأرقام لاتينية 0-9
  const money = formatCurrency(1250.5);
  assert.match(money, /1,250\.50/);
  assert.doesNotMatch(money, /[٠-٩]/);

  console.log("✅ Voucher math/balancing/reversal/cash statement: OK");
}

main();
