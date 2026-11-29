import { prisma } from "../prisma";

export interface TaxDeclarationDraft {
  totalSales: number;
  totalSalesVat: number;
  totalPurchases: number;
  totalPurchasesVat: number;
  netVatDue: number;
}

const n = (value: unknown) => Math.round(Number(value ?? 0) * 100) / 100;

/**
 * مسودة الإقرار: مخرجات الضريبة من الفواتير المُصدَرة، ومدخلاتها من حساب مستقل (2250).
 * لا تُستنتج الضريبة من المخزون/المصروفات لأنها تُحتسب مرتين وتُظهر صافياً خاطئاً.
 */
export async function buildTaxDeclarationDraft(
  tenantId: string,
  from: Date,
  to: Date
): Promise<TaxDeclarationDraft> {
  const [sales, accounts] = await Promise.all([
    prisma.invoice.aggregate({
      where: {
        tenantId,
        status: { in: ["ISSUED", "REPORTED", "CLEARED"] },
        issueDate: { gte: from, lte: to },
      },
      _sum: { totalExcludingVat: true, vatAmount: true },
    }),
    prisma.account.findMany({
      where: { tenantId, code: { in: ["2200", "2250", "1300", "5000"] } },
      select: { id: true, code: true },
    }),
  ]);

  const accountId = (code: string) => accounts.find((account) => account.code === code)?.id;
  const outputAccountId = accountId("2200");
  const inputAccountId = accountId("2250");
  const range = { tenantId, status: "POSTED" as const, date: { gte: from, lte: to } };

  // summed inside PostgreSQL — لا تحميل كل سطور القيود في الذاكرة.
  const [inputLines, fallbackOutputLines, purchaseLines] = await Promise.all([
    inputAccountId
      ? prisma.journalEntryLine.aggregate({
          where: { accountId: inputAccountId, entry: range },
          _sum: { debit: true, credit: true },
        })
      : null,
    outputAccountId
      ? prisma.journalEntryLine.aggregate({
          where: { accountId: outputAccountId, entry: range },
          _sum: { debit: true, credit: true },
        })
      : null,
    prisma.journalEntryLine.aggregate({
      where: {
        accountId: { in: [accountId("1300"), accountId("5000")].filter((id): id is string => Boolean(id)) },
        entry: range,
      },
      _sum: { debit: true, credit: true },
    }),
  ]);

  // المدخلات: رصيد حساب 2250 المدين؛ وللبيئات القديمة نقرأ الجانب المدين من 2200 فقط.
  const ledgerInput = inputLines
    ? Number(inputLines._sum.debit ?? 0) - Number(inputLines._sum.credit ?? 0)
    : Math.max(0, Number(fallbackOutputLines?._sum.debit ?? 0));
  const inputVat = Math.max(0, n(ledgerInput));
  const grossPurchases = Number(purchaseLines._sum.debit ?? 0) - Number(purchaseLines._sum.credit ?? 0);

  const outputVat = n(sales._sum.vatAmount);
  return {
    totalSales: n(sales._sum.totalExcludingVat),
    totalSalesVat: outputVat,
    totalPurchases: Math.max(0, n(grossPurchases - inputVat)),
    totalPurchasesVat: inputVat,
    netVatDue: n(outputVat - inputVat),
  };
}
