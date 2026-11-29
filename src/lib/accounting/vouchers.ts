import type {
  PaymentMethod,
  Prisma,
  VoucherAccountKind,
  VoucherStatus,
  VoucherType,
} from "@prisma/client";
import { prisma } from "../prisma";
import { logTxEvent, type RequestContext } from "../security/audit";
import { round2 } from "../utils";
import { matchesAccountKind } from "./voucher-accounts";
import {
  reverseLines,
  voucherJournalNumber,
  voucherLines,
  voucherNumber,
} from "./voucher-math";

export type CreateVoucherInput = {
  tenantId: string;
  type: VoucherType;
  accountKind: VoucherAccountKind;
  branchId: string;
  date: string;
  accountId: string;
  counterAccountId: string;
  customerId?: string | null;
  supplierId?: string | null;
  supplierInvoiceId?: string | null;
  partyName: string;
  amount: number;
  method: PaymentMethod;
  reference?: string | null;
  description?: string | null;
  createdById?: string | null;
};

export const voucherInclude = {
  account: true,
  counterAccount: true,
  customer: true,
  supplier: true,
  supplierInvoice: { select: { id: true, number: true } },
  branch: true,
  createdBy: { select: { id: true, name: true, email: true } },
  journalEntry: {
    include: {
      lines: { include: { account: true }, orderBy: { lineNumber: "asc" as const } },
    },
  },
} satisfies Prisma.VoucherInclude;

export type VoucherWithRelations = Prisma.VoucherGetPayload<{
  include: typeof voucherInclude;
}>;

export function serializeVoucher(voucher: VoucherWithRelations) {
  return {
    id: voucher.id,
    number: voucher.number,
    type: voucher.type,
    accountKind: voucher.accountKind,
    branchId: voucher.branchId,
    branch: voucher.branch
      ? { id: voucher.branch.id, name: voucher.branch.name, nameAr: voucher.branch.nameAr, code: voucher.branch.code }
      : null,
    date: voucher.date.toISOString().slice(0, 10),
    accountId: voucher.accountId,
    counterAccountId: voucher.counterAccountId,
    account: {
      id: voucher.account.id,
      code: voucher.account.code,
      nameAr: voucher.account.nameAr,
      name: voucher.account.name,
    },
    counterAccount: {
      id: voucher.counterAccount.id,
      code: voucher.counterAccount.code,
      nameAr: voucher.counterAccount.nameAr,
      name: voucher.counterAccount.name,
    },
    customerId: voucher.customerId,
    customer: voucher.customer
      ? { id: voucher.customer.id, name: voucher.customer.name, nameAr: voucher.customer.nameAr }
      : null,
    supplierId: voucher.supplierId,
    supplier: voucher.supplier
      ? { id: voucher.supplier.id, name: voucher.supplier.name, nameAr: voucher.supplier.nameAr }
      : null,
    supplierInvoiceId: voucher.supplierInvoiceId,
    supplierInvoiceNumber: voucher.supplierInvoice?.number ?? null,
    partyName: voucher.partyName,
    amount: Number(voucher.amount),
    method: voucher.method,
    reference: voucher.reference,
    description: voucher.description,
    status: voucher.status,
    journalEntryId: voucher.journalEntryId,
    journalEntry: voucher.journalEntry
      ? {
          id: voucher.journalEntry.id,
          entryNumber: voucher.journalEntry.entryNumber,
          lines: voucher.journalEntry.lines.map((line) => ({
            lineNumber: line.lineNumber,
            accountId: line.accountId,
            accountCode: line.account.code,
            accountName: line.account.nameAr ?? line.account.name,
            debit: Number(line.debit),
            credit: Number(line.credit),
            description: line.description,
          })),
        }
      : null,
    cancelledAt: voucher.cancelledAt?.toISOString() ?? null,
    cancelReason: voucher.cancelReason,
    createdBy: voucher.createdBy,
    createdAt: voucher.createdAt.toISOString(),
  };
}

export type SerializedVoucher = ReturnType<typeof serializeVoucher>;

/** عدّاد ذري: upsert + increment داخل المعاملة — لا تكرار عند التزامن */
export async function nextDocumentSequence(
  tx: Prisma.TransactionClient,
  tenantId: string,
  key: string,
): Promise<number> {
  const row = await tx.documentCounter.upsert({
    where: { tenantId_key: { tenantId, key } },
    update: { lastValue: { increment: 1 } },
    create: { tenantId, key, lastValue: 1 },
    select: { lastValue: true },
  });
  return row.lastValue;
}

async function validateAccounts(
  tx: Prisma.TransactionClient,
  tenantId: string,
  accountId: string,
  counterAccountId: string,
  accountKind: VoucherAccountKind,
) {
  const accounts = await tx.account.findMany({
    where: { tenantId, id: { in: [accountId, counterAccountId] }, isActive: true },
    select: { id: true, code: true, name: true, nameAr: true, type: true, nature: true },
  });
  if (accounts.length !== 2) throw new Error("VOUCHER_ACCOUNT_INVALID");
  const cash = accounts.find((account) => account.id === accountId);
  if (!cash || cash.type !== "ASSET" || cash.nature !== "DEBIT" || !/^11/.test(cash.code)) {
    throw new Error("VOUCHER_ACCOUNT_NOT_CASH");
  }
  if (!matchesAccountKind(cash, accountKind)) throw new Error("VOUCHER_ACCOUNT_KIND_MISMATCH");
}

async function validateBranch(
  tx: Prisma.TransactionClient,
  tenantId: string,
  branchId: string | undefined,
) {
  if (!branchId) throw new Error("VOUCHER_BRANCH_REQUIRED");
  const branch = await tx.branch.findFirst({
    where: { id: branchId, tenantId },
    select: { id: true },
  });
  if (!branch) throw new Error("VOUCHER_BRANCH_INVALID");
}

/** إنشاء السند وقيده المحاسبي المتوازن داخل معاملة واحدة */
export async function createVoucherTx(
  tx: Prisma.TransactionClient,
  input: CreateVoucherInput,
  audit: RequestContext,
) {
  if (input.accountId === input.counterAccountId) {
    throw new Error("VOUCHER_SAME_ACCOUNT");
  }
  await validateBranch(tx, input.tenantId, input.branchId);
  await validateAccounts(
    tx,
    input.tenantId,
    input.accountId,
    input.counterAccountId,
    input.accountKind,
  );

  if (input.supplierInvoiceId) {
    if (input.type !== "PAYMENT" || !input.supplierId) {
      throw new Error("VOUCHER_SUPPLIER_PAYMENT_INVALID");
    }
    const counter = await tx.account.findUniqueOrThrow({
      where: { id: input.counterAccountId },
      select: { code: true },
    });
    if (counter.code !== "2100") throw new Error("VOUCHER_COUNTER_NOT_SUPPLIER");

    // قفل الفاتورة قبل حساب الرصيد المشتق؛ منع دفعين متزامنين يتجاوزان المبلغ.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`supplier-invoice-pay:${input.supplierInvoiceId}`})::bigint)`;
    const invoice = await tx.supplierInvoice.findFirst({
      where: { id: input.supplierInvoiceId, tenantId: input.tenantId, status: "POSTED" },
      select: { id: true, supplierId: true, total: true },
    });
    if (!invoice || invoice.supplierId !== input.supplierId) {
      throw new Error("VOUCHER_SUPPLIER_INVOICE_INVALID");
    }
    const paid = await tx.voucher.aggregate({
      where: { tenantId: input.tenantId, supplierInvoiceId: input.supplierInvoiceId, status: "POSTED" },
      _sum: { amount: true },
    });
    if (round2(Number(paid._sum.amount ?? 0) + Number(input.amount)) > round2(Number(invoice.total)) + 0.01) {
      throw new Error("VOUCHER_PAYMENT_EXCEEDS_BALANCE");
    }
  }

  const lines = voucherLines(input.type, {
    accountId: input.accountId,
    counterAccountId: input.counterAccountId,
    amount: input.amount,
    partyName: input.partyName,
    description: input.description,
  });

  const date = new Date(`${input.date}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) throw new Error("VOUCHER_INVALID_DATE");
  const year = date.getUTCFullYear();

  const voucherSeq = await nextDocumentSequence(
    tx,
    input.tenantId,
    `${input.type === "RECEIPT" ? "RV" : "PV"}-${year}`,
  );
  const journalSeq = await nextDocumentSequence(tx, input.tenantId, `JV-${year}`);
  const number = voucherNumber(input.type, year, voucherSeq);

  const journal = await tx.journalEntry.create({
    data: {
      tenantId: input.tenantId,
      entryNumber: voucherJournalNumber(year, journalSeq),
      date,
      description: `سند ${input.type === "RECEIPT" ? "قبض" : "صرف"} ${number} — ${input.partyName.trim()}`,
      source: "PAYMENT",
      reference: number,
      createdById: input.createdById,
      status: "POSTED",
      lines: {
        create: lines.map((line) => ({
          lineNumber: line.lineNumber,
          accountId: line.accountId,
          debit: line.debit,
          credit: line.credit,
          description: line.description,
        })),
      },
    },
  });

  const voucher = await tx.voucher.create({
    data: {
      tenantId: input.tenantId,
      type: input.type,
      accountKind: input.accountKind,
      branchId: input.branchId,
      number,
      date,
      accountId: input.accountId,
      counterAccountId: input.counterAccountId,
      customerId: input.customerId ?? null,
      supplierId: input.supplierInvoiceId ? input.supplierId ?? null : null,
      supplierInvoiceId: input.supplierInvoiceId ?? null,
      partyName: input.partyName.trim(),
      amount: lines[0].debit,
      method: input.method,
      reference: input.reference?.trim() || null,
      description: input.description?.trim() || null,
      status: "POSTED",
      journalEntryId: journal.id,
      createdById: input.createdById ?? null,
    },
    include: voucherInclude,
  });

  await logTxEvent(tx, {
    ...audit,
    type: "VOUCHER_CREATED",
    severity: "info",
    detail: `سند ${number} بقيمة ${Number(voucher.amount)} للطرف ${voucher.partyName}`,
    source: "accounting",
    tenantId: input.tenantId,
  });

  return serializeVoucher(voucher);
}

export function createVoucher(input: CreateVoucherInput, audit: RequestContext) {
  return prisma.$transaction((tx) => createVoucherTx(tx, input, audit));
}

/** إلغاء السند بقيد عكسي — القيد الأصلي يبقى في سجل القيود */
export async function cancelVoucherTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  voucherId: string,
  reason: string | null,
  audit: RequestContext,
) {
  const existing = await tx.voucher.findFirst({
    where: { id: voucherId, tenantId },
    include: voucherInclude,
  });
  if (!existing) throw new Error("VOUCHER_NOT_FOUND");
  if (existing.status === "CANCELLED") throw new Error("VOUCHER_ALREADY_CANCELLED");
  if (!existing.journalEntry) throw new Error("VOUCHER_JOURNAL_MISSING");

  // تحديث مشروط ذري يمنع قيدين عكسيين عند إلغاء السند مرتين في نفس اللحظة
  const claimed = await tx.voucher.updateMany({
    where: { id: voucherId, tenantId, status: "POSTED" },
    data: {
      status: "CANCELLED",
      cancelledAt: new Date(),
      cancelReason: reason?.trim() || null,
    },
  });
  if (claimed.count !== 1) throw new Error("VOUCHER_ALREADY_CANCELLED");

  // العكس قيد جديد بتاريخ الإلغاء: تأريخه بتاريخ السند الأصلي يغيّر فترات مغلقة
  // ويجعل كشف الفترة لا يتطابق مع دفتر القيود.
  const cancelledAt = new Date();
  const year = cancelledAt.getUTCFullYear();
  const sequence = await nextDocumentSequence(tx, tenantId, `JV-${year}`);
  const reversal = await tx.journalEntry.create({
    data: {
      tenantId,
      entryNumber: voucherJournalNumber(year, sequence),
      date: cancelledAt,
      description: `عكس سند ${existing.number}${reason?.trim() ? ` — ${reason.trim()}` : ""}`,
      source: "PAYMENT",
      reference: `REV-${existing.number}`,
      status: "POSTED",
      lines: {
        create: reverseLines(existing.journalEntry.lines).map((line) => ({
          lineNumber: line.lineNumber,
          accountId: line.accountId,
          debit: line.debit,
          credit: line.credit,
          description: line.description,
        })),
      },
    },
  });

  const updated = await tx.voucher.findUniqueOrThrow({
    where: { id: voucherId },
    include: voucherInclude,
  });

  await logTxEvent(tx, {
    ...audit,
    type: "VOUCHER_CANCELLED",
    severity: "warning",
    detail: `أُلغي السند ${existing.number} بقيد عكسي ${reversal.entryNumber}`,
    source: "accounting",
    tenantId,
  });

  return { ...serializeVoucher(updated), reversalEntryNumber: reversal.entryNumber };
}

export function cancelVoucher(
  tenantId: string,
  voucherId: string,
  reason: string | null,
  audit: RequestContext,
) {
  return prisma.$transaction((tx) => cancelVoucherTx(tx, tenantId, voucherId, reason, audit));
}

export type VoucherFilters = {
  type?: VoucherType;
  status?: VoucherStatus;
  branchId?: string;
  userId?: string;
  accountKind?: VoucherAccountKind;
  from?: Date;
  to?: Date;
};

export async function listVouchers(tenantId: string, filters: VoucherFilters = {}) {
  const dateFilter = filters.from || filters.to ? { ...(filters.from ? { gte: filters.from } : {}), ...(filters.to ? { lte: filters.to } : {}) } : undefined;
  const vouchers = await prisma.voucher.findMany({
    where: {
      tenantId,
      ...(filters.type ? { type: filters.type } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.branchId ? { branchId: filters.branchId } : {}),
      ...(filters.userId ? { createdById: filters.userId } : {}),
      ...(filters.accountKind ? { accountKind: filters.accountKind } : {}),
      ...(dateFilter ? { date: dateFilter } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: voucherInclude,
  });
  return vouchers.map(serializeVoucher);
}

export async function getVoucher(tenantId: string, voucherId: string) {
  const voucher = await prisma.voucher.findFirst({
    where: { id: voucherId, tenantId },
    include: voucherInclude,
  });
  if (!voucher) throw new Error("VOUCHER_NOT_FOUND");
  return serializeVoucher(voucher);
}
