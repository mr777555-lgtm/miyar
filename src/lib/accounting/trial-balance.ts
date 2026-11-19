import { prisma } from "../prisma";

export interface TrialBalanceRow {
  accountId: string;
  code: string;
  name: string;
  nameAr: string | null;
  nature: string;
  debit: number;
  credit: number;
  balance: number;
}

export interface TrialBalanceResult {
  rows: TrialBalanceRow[];
  totalDebit: number;
  totalCredit: number;
  balanced: boolean;
}

/** ميزان المراجعة: يجميع القيود المؤكدة (POSTED) ضمن فترة اختيارية */
export async function getTrialBalance(
  tenantId: string,
  from?: Date,
  to?: Date
): Promise<TrialBalanceResult> {
  const [accounts, lines] = await Promise.all([
    prisma.account.findMany({
      where: { tenantId, isActive: true },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true, nameAr: true, nature: true },
    }),
    prisma.journalEntryLine.findMany({
      where: {
        entry: {
          tenantId,
          status: "POSTED",
          ...(from || to
            ? { date: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
            : {}),
        },
      },
      select: { accountId: true, debit: true, credit: true },
    }),
  ]);

  const totals = new Map<string, { debit: number; credit: number }>();
  for (const line of lines) {
    const current = totals.get(line.accountId) ?? { debit: 0, credit: 0 };
    current.debit += Number(line.debit);
    current.credit += Number(line.credit);
    totals.set(line.accountId, current);
  }

  const rows: TrialBalanceRow[] = accounts.map((account) => {
    const value = totals.get(account.id) ?? { debit: 0, credit: 0 };
    const debit = Math.round(value.debit * 100) / 100;
    const credit = Math.round(value.credit * 100) / 100;
    return {
      accountId: account.id,
      code: account.code,
      name: account.name,
      nameAr: account.nameAr,
      nature: account.nature,
      debit,
      credit,
      balance: Math.round((debit - credit) * 100) / 100,
    };
  });

  const totalDebit = Math.round(rows.reduce((s, r) => s + r.debit, 0) * 100) / 100;
  const totalCredit = Math.round(rows.reduce((s, r) => s + r.credit, 0) * 100) / 100;

  return {
    rows,
    totalDebit,
    totalCredit,
    balanced: Math.abs(totalDebit - totalCredit) < 0.01,
  };
}
