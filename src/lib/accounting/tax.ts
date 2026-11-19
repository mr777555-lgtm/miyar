import { prisma } from "../prisma";

export interface TaxDeclarationDraft {
  totalSales: number;
  totalSalesVat: number;
  totalPurchases: number;
  totalPurchasesVat: number;
  netVatDue: number;
}

const n = (value: unknown) => Math.round(Number(value ?? 0) * 100) / 100;

/** حساب مسودة الإقرار الضريبي من الفواتير ومن حساب ضريبة القيمة المضافة (2200) */
export async function buildTaxDeclarationDraft(
  tenantId: string,
  from: Date,
  to: Date
): Promise<TaxDeclarationDraft> {
  const [sales, vatAccount] = await Promise.all([
    prisma.invoice.aggregate({
      where: {
        tenantId,
        status: { in: ["ISSUED", "REPORTED", "CLEARED"] },
        issueDate: { gte: from, lte: to },
      },
      _sum: { totalExcludingVat: true, vatAmount: true },
    }),
    prisma.account.findFirst({
      where: { tenantId, code: "2200" },
      select: { id: true },
    }),
  ]);

  let inputVat = 0;
  let purchases = 0;
  if (vatAccount) {
    const [vatLines, purchaseLines] = await Promise.all([
      prisma.journalEntryLine.findMany({
        where: {
          accountId: vatAccount.id,
          entry: { tenantId, status: "POSTED", date: { gte: from, lte: to } },
        },
        select: { debit: true, credit: true },
      }),
      prisma.journalEntryLine.findMany({
        where: {
          account: { tenantId, code: { in: ["1300", "5000"] } },
          entry: { tenantId, status: "POSTED", date: { gte: from, lte: to } },
        },
        select: { debit: true, credit: true },
      }),
    ]);
    inputVat = n(vatLines.reduce((sum, l) => sum + Number(l.debit) - Number(l.credit), 0));
    purchases = n(purchaseLines.reduce((sum, l) => sum + Number(l.debit) - Number(l.credit), 0));
  }

  const outputVat = n(sales._sum.vatAmount);
  return {
    totalSales: n(sales._sum.totalExcludingVat),
    totalSalesVat: outputVat,
    totalPurchases: Math.max(0, purchases),
    totalPurchasesVat: Math.max(0, inputVat),
    netVatDue: n(outputVat - Math.max(0, inputVat)),
  };
}
