import type { Prisma } from "@prisma/client";
import { prisma } from "../prisma";

export interface AutoJournalInput {
  tenantId: string;
  invoiceId: string;
  entryNumber: string;
  date: Date;
  description: string;
  paymentMethod: "CASH" | "CARD" | "BANK_TRANSFER" | "APPLE_PAY" | "OTHER";
  netAmount: number;
  vatAmount: number;
  total: number;
}

/**
 * قيد محاسبي آلي للفاتورة:
 *  مدين: النقدية (1100) أو العملاء (1200) = الإجمالي
 *  دائن: المبيعات (4000) = الصافي
 *  دائن: ضريبة القيمة المضافة المستحقة (2200) = الضريبة
 */
export async function createInvoiceJournalEntry(
  tx: Prisma.TransactionClient,
  input: AutoJournalInput
) {
  const codes = await tx.account.findMany({
    where: { tenantId: input.tenantId, code: { in: ["1100", "1200", "2200", "4000"] } },
    select: { id: true, code: true },
  });
  const byCode = new Map(codes.map((a) => [a.code, a.id]));
  const debitCode = input.paymentMethod === "CASH" ? "1100" : "1200";

  const debitAccount = byCode.get(debitCode);
  const revenueAccount = byCode.get("4000");
  const vatAccount = byCode.get("2200");
  if (!debitAccount || !revenueAccount || !vatAccount) {
    throw new Error("CHART_OF_ACCOUNTS_INCOMPLETE");
  }

  return tx.journalEntry.create({
    data: {
      tenantId: input.tenantId,
      entryNumber: input.entryNumber,
      date: input.date,
      description: input.description,
      source: "INVOICE",
      reference: input.invoiceId,
      invoiceId: input.invoiceId,
      status: "POSTED",
      lines: {
        create: [
          { lineNumber: 1, accountId: debitAccount, debit: input.total, credit: 0 },
          { lineNumber: 2, accountId: revenueAccount, debit: 0, credit: input.netAmount },
          { lineNumber: 3, accountId: vatAccount, debit: 0, credit: input.vatAmount },
        ],
      },
    },
  });
}
