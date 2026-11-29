import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import type { BankActor } from "../src/lib/accounting/bank-reconciliation-core";
import {
  cancelBankStatementTx,
  finalizeBankStatementTx,
  ignoreBankLineTx,
  importBankStatementTx,
  matchBankLineTx,
  suggestBankMatchesTx,
  unmatchBankLineTx,
} from "../src/lib/accounting/bank-reconciliation-core";
import { createVoucherTx } from "../src/lib/accounting/vouchers";
import { HttpError } from "../src/lib/errors";
import type { RequestContext } from "../src/lib/security/audit";

const prisma = new PrismaClient();

const audit: RequestContext = {
  ip: "127.0.0.1", path: "(integration)", method: "POST", userAgent: "bank-reconciliation-integration",
};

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
  const other = await prisma.branch.findFirstOrThrow({ where: { tenantId: tenant.id, id: { not: branch.id } } }).catch(async () =>
    prisma.branch.create({
      data: { tenantId: tenant.id, code: `BANK-OTHER-${Date.now().toString(36)}`, name: "فرع آخر للاختبار", nameAr: "فرع آخر للاختبار" },
    }),
  );
  const user = await prisma.user.findFirstOrThrow({
    where: { tenantId: tenant.id, isActive: true, role: { in: ["ADMIN", "ACCOUNTANT"] } },
  });
  const counter = await prisma.account.findFirstOrThrow({ where: { tenantId: tenant.id, code: "4000" } });
  const stamp = Date.now().toString(36);
  const bankCode = `1120-${stamp}`.slice(0, 40);
  const bank = await prisma.account.create({
    data: { tenantId: tenant.id, code: bankCode, name: `Bank ${stamp}`, nameAr: `بنك اختبار ${stamp}`, type: "ASSET", nature: "DEBIT" },
  });

  const actor: BankActor = { id: user.id, tenantId: tenant.id, branchId: branch.id, scopeBranchId: branch.id };
  const day = "2026-11-20";
  const voucher = await prisma.$transaction((tx) =>
    createVoucherTx(
      tx,
      {
        tenantId: tenant.id,
        type: "RECEIPT",
        accountKind: "BANK",
        branchId: branch.id,
        date: day,
        accountId: bank.id,
        counterAccountId: counter.id,
        partyName: "عميل بنكي للاختبار",
        amount: 1000,
        method: "BANK_TRANSFER",
        reference: "TRX-BANK-1",
        createdById: user.id,
      },
      audit,
    ),
  );
  assert.equal(voucher.accountKind, "BANK");

  const statement = await prisma.$transaction((tx) =>
    importBankStatementTx(
      tx,
      {
        accountId: bank.id,
        periodFrom: new Date("2026-11-01T00:00:00Z"),
        periodTo: new Date("2026-11-30T00:00:00Z"),
        reference: `STMT-${stamp}`,
        rows: [
          { lineNumber: 1, bookingDate: day, description: "تحويل وارد من عميل بنكي للاختبار", amount: 1000, reference: "TRX-BANK-1", currency: "SAR" },
          { lineNumber: 2, bookingDate: "2026-11-21", description: "سحب آلي", amount: -250, reference: "TRX-BANK-2", currency: "SAR" },
        ],
      },
      actor,
      audit,
    ),
  );
  assert.equal(statement.status, "IMPORTED");
  assert.equal(statement.totals.unmatched, 2);
  const [line1, line2] = statement.lines;

  // المقترحات لا تثبّت أي مطابقة.
  const suggestions = await prisma.$transaction((tx) => suggestBankMatchesTx(tx, tenant.id, line1.id, actor));
  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].voucherId, voucher.id);
  assert.equal(await prisma.bankStatementLine.count({ where: { id: line1.id, status: "MATCHED" } }), 0);

  // تأكيد بشري واحد يربط السطر بالسند.
  const matched = await prisma.$transaction((tx) => matchBankLineTx(tx, tenant.id, line1.id, voucher.id, actor, audit));
  assert.equal(matched.totals.matched, 1);
  assert.equal(matched.lines[0].matchedVoucher?.id, voucher.id);

  // فك المطابقة يُحرّر السند، ثم يمكن تأكيده من جديد على كشف مفتوح.
  const unmatched = await prisma.$transaction((tx) => unmatchBankLineTx(tx, tenant.id, line1.id, actor, audit));
  assert.equal(unmatched.totals.unmatched, 2);
  const rematched = await prisma.$transaction((tx) => matchBankLineTx(tx, tenant.id, line1.id, voucher.id, actor, audit));
  assert.equal(rematched.totals.matched, 1);

  // لا يمكن استخدام نفس السند لسطر آخر حتى لو تساوى المبلغ.
  const statement2 = await prisma.$transaction((tx) =>
    importBankStatementTx(
      tx,
      {
        accountId: bank.id,
        periodFrom: new Date("2026-11-01T00:00:00Z"),
        periodTo: new Date("2026-11-30T00:00:00Z"),
        reference: `STMT-2-${stamp}`,
        rows: [{ lineNumber: 1, bookingDate: day, description: "تحويل مكرر", amount: 1000, reference: "TRX-BANK-1", currency: "SAR" }],
      },
      actor,
      audit,
    ),
  );
  await expectHttp(
    prisma.$transaction((tx) => matchBankLineTx(tx, tenant.id, statement2.lines[0].id, voucher.id, actor, audit)),
    409,
    "BANK_VOUCHER_ALREADY_MATCHED",
  );

  // المبلغ والتاريخ قيدان صارحان قبل أي مطابقة.
  await expectHttp(
    prisma.$transaction((tx) => matchBankLineTx(tx, tenant.id, line2.id, voucher.id, actor, audit)),
    422,
    "BANK_MATCH_AMOUNT_MISMATCH",
  );
  const oldStatement = await prisma.$transaction((tx) =>
    importBankStatementTx(
      tx,
      {
        accountId: bank.id,
        periodFrom: new Date("2026-01-01T00:00:00Z"),
        periodTo: new Date("2026-12-31T00:00:00Z"),
        reference: `STMT-OLD-${stamp}`,
        rows: [{ lineNumber: 1, bookingDate: "2026-01-02", description: "سطر قديم", amount: 1000, reference: null, currency: "SAR" }],
      },
      actor,
      audit,
    ),
  );
  await expectHttp(
    prisma.$transaction((tx) => matchBankLineTx(tx, tenant.id, oldStatement.lines[0].id, voucher.id, actor, audit)),
    422,
    "BANK_MATCH_DATE_OUT_OF_RANGE",
  );

  // نطاق الفرع الصارم: سطر فرع آخر غير مرئي أصلاً.
  await expectHttp(
    prisma.$transaction((tx) => suggestBankMatchesTx(tx, tenant.id, line2.id, { ...actor, scopeBranchId: other.id })),
    404,
    "BANK_STATEMENT_LINE_NOT_FOUND",
  );

  // الإقرار بوجود فروق يحتاج سبباً مسجّلاً، ثم يُقفل الكشف.
  await expectHttp(
    prisma.$transaction((tx) => finalizeBankStatementTx(tx, tenant.id, statement.id, null, actor, audit)),
    422,
    "BANK_STATEMENT_NOTES_REQUIRED",
  );
  const finalized = await prisma.$transaction((tx) =>
    finalizeBankStatementTx(tx, tenant.id, statement.id, "السحب الآلي سيُطابق في كشف الشهر القادم", actor, audit),
  );
  assert.equal(finalized.status, "RECONCILED");
  await expectHttp(
    prisma.$transaction((tx) => unmatchBankLineTx(tx, tenant.id, line1.id, actor, audit)),
    409,
    "BANK_STATEMENT_LOCKED",
  );

  // استبعاد سطر بسبب مسجّل على كشف مفتوح.
  const ignored = await prisma.$transaction((tx) =>
    ignoreBankLineTx(tx, tenant.id, statement2.lines[0].id, "رسوم بنكية بلا سند مقابل", actor, audit),
  );
  assert.equal(ignored.lines[0].status, "IGNORED");
  assert.equal(ignored.totals.ignored, 1);

  const cancelled = await prisma.$transaction((tx) =>
    cancelBankStatementTx(tx, tenant.id, statement2.id, "استيراد خاطئ", actor, audit),
  );
  assert.equal(cancelled.status, "CANCELLED");
  await expectHttp(
    prisma.$transaction((tx) => ignoreBankLineTx(tx, tenant.id, statement2.lines[0].id, "محاولة بعد الإلغاء", actor, audit)),
    409,
    "BANK_STATEMENT_LOCKED",
  );

  // لا أثر محاسبي جديد: عدد القيود مرتبط بعدد السندات فقط.
  const voucherJournals = await prisma.journalEntry.count({ where: { tenantId: tenant.id, source: "PAYMENT", reference: voucher.number } });
  assert.equal(voucherJournals, 1);
  assert.equal(
    await prisma.journalEntry.count({ where: { tenantId: tenant.id, source: "PAYMENT", reference: { contains: `STMT-${stamp}` } } }),
    0,
  );

  await prisma.bankStatement.deleteMany({
    where: {
      tenantId: tenant.id,
      reference: { in: [statement.reference, statement2.reference, oldStatement.reference].filter((value): value is string => Boolean(value)) },
    },
  });
  // الحساب والسند يبقيان لأن القيد المحاسبي مرتبط بهما؛ رمز الحساب فريد لكل تشغيل.
  console.log("bank-reconciliation-integration: OK");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
