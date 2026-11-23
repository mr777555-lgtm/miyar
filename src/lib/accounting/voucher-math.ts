import type { VoucherType } from "@prisma/client";
import { round2 } from "../utils";

export type VoucherLineInput = {
  lineNumber: number;
  accountId: string;
  debit: number;
  credit: number;
  description: string | null;
};

const pad = (value: number) => String(value).padStart(5, "0");

/** RV-2026-00001 / PV-2026-00001 */
export function voucherNumber(type: VoucherType, year: number, sequence: number): string {
  const prefix = type === "RECEIPT" ? "RV" : "PV";
  return `${prefix}-${year}-${pad(sequence)}`;
}

/** نطاق مستقل لقيود السندات (JV) حتى لا يتعارض مع JE الخاص بالفواتير والقيود اليدوية */
export function voucherJournalNumber(year: number, sequence: number): string {
  return `JV-${year}-${pad(sequence)}`;
}

/**
 * سند القبض: مدين النقدية / دائن الحساب المقابل.
 * سند الصرف: مدين الحساب المقابل / دائن النقدية.
 */
export function voucherLines(
  type: VoucherType,
  input: {
    accountId: string;
    counterAccountId: string;
    amount: number;
    partyName: string;
    description?: string | null;
  },
): VoucherLineInput[] {
  const amount = round2(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("VOUCHER_INVALID_AMOUNT");
  }
  if (input.accountId === input.counterAccountId) {
    throw new Error("VOUCHER_SAME_ACCOUNT");
  }

  const party = input.partyName.trim();
  const note = input.description?.trim() || null;
  const cashFirst = type === "RECEIPT";
  const cashLabel = cashFirst ? `قبض من ${party}` : `صرف إلى ${party}`;
  const counterLabel = cashFirst ? `تحصيل ${party}` : `دفع إلى ${party}`;

  const first: VoucherLineInput = {
    lineNumber: 1,
    accountId: cashFirst ? input.accountId : input.counterAccountId,
    debit: amount,
    credit: 0,
    description: cashFirst ? cashLabel : counterLabel,
  };
  const second: VoucherLineInput = {
    lineNumber: 2,
    accountId: cashFirst ? input.counterAccountId : input.accountId,
    debit: 0,
    credit: amount,
    description: cashFirst ? counterLabel : cashLabel,
  };
  if (note) {
    first.description = `${first.description} — ${note}`;
    second.description = `${second.description} — ${note}`;
  }
  return [first, second];
}

type DecimalLike = number | string | { toNumber(): number };
const toNumber = (value: DecimalLike) =>
  typeof value === "number" ? value : typeof value === "string" ? Number(value) : value.toNumber();

/** قيد عكسي بمبالغ معكوسة عند إلغاء السند — لا يُحذف القيد الأصلي */
export function reverseLines(
  lines: Array<{ accountId: string; debit: DecimalLike; credit: DecimalLike; description?: string | null }>,
): VoucherLineInput[] {
  return lines.map((line, index) => ({
    lineNumber: index + 1,
    accountId: line.accountId,
    debit: round2(toNumber(line.credit)),
    credit: round2(toNumber(line.debit)),
    description: `عكس: ${line.description ?? ""}`.trim().replace(/:$/, ""),
  }));
}
