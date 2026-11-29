import type { Prisma, PrismaClient } from "@prisma/client";
import { HttpError } from "@/lib/errors";
import { accountKinds } from "@/lib/accounting/voucher-accounts";
import {
  BANK_IMPORT_LIMITS,
  reconciliationTotals,
  suggestMatches,
  type BankRowInput,
  type MatchableVoucher,
} from "@/lib/accounting/bank-statement";
import { logTxEvent, type RequestContext } from "@/lib/security/audit";

export type BankActor = {
  id: string;
  tenantId: string;
  branchId: string | null;
  isPlatformAdmin?: boolean;
  /// نطاق قراءة الفرع؛ عند existence يُخفى السند خارج النطاق ولا يُطابق عليه.
  scopeBranchId?: string | null;
  /// إن وُجد يُلزم المسار بأن السطر ينتمي إلى هذا الكشف تحديداً.
  expectedStatementId?: string;
};

export type ImportBankStatementInput = {
  accountId: string;
  periodFrom: Date;
  periodTo: Date;
  reference?: string | null;
  notes?: string | null;
  rows: BankRowInput[];
};

type Tx = Prisma.TransactionClient;

const lineInclude = {
  matchedVoucher: { select: { id: true, number: true, date: true, partyName: true, branchId: true, reference: true, amount: true, type: true, status: true } },
  matchedBy: { select: { name: true } },
} satisfies Prisma.BankStatementLineInclude;

export const statementInclude = {
  account: { select: { id: true, code: true, name: true, nameAr: true } },
  importedBy: { select: { name: true } },
  lines: { orderBy: { lineNumber: "asc" as const }, include: lineInclude },
} satisfies Prisma.BankStatementInclude;

function err(status: number, code: string): HttpError {
  return new HttpError(status, code, code);
}

async function lockStatement(tx: Tx, tenantId: string, id: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`bank-statement:${tenantId}:${id}`})::bigint)`;
}

function day(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function auditInput(audit: RequestContext, type: string, tenantId: string, detail: string) {
  return { ...audit, type, severity: "info", source: "bank-reconciliation", tenantId, detail: detail.slice(0, 200) };
}

export function voucherSignedAmount(voucher: { type: string; amount: unknown }): number {
  const value = Number(voucher.amount);
  return voucher.type === "RECEIPT" ? value : -value;
}

export function serializeBankLine(line: Prisma.BankStatementLineGetPayload<{ include: typeof lineInclude }>, scopeBranchId?: string | null) {
  const voucher = line.matchedVoucher;
  const visible = voucher && (!scopeBranchId || voucher.branchId === scopeBranchId);
  return {
    id: line.id,
    lineNumber: line.lineNumber,
    bookingDate: day(line.bookingDate),
    description: line.description,
    amount: Number(line.amount),
    reference: line.reference,
    currency: line.currency,
    status: line.status,
    ignoreReason: line.ignoreReason,
    matchedAt: line.matchedAt ? line.matchedAt.toISOString() : null,
    matchedBy: line.matchedBy?.name ?? null,
    matchedVoucher: visible && voucher ? {
      id: voucher.id,
      number: voucher.number,
      date: day(voucher.date),
      partyName: voucher.partyName,
      amount: Number(voucher.amount),
      type: voucher.type,
    } : null,
  };
}

export function serializeBankStatement(
  statement: Prisma.BankStatementGetPayload<{ include: typeof statementInclude }>,
  scopeBranchId?: string | null,
) {
  const lines = statement.lines.map((line) => serializeBankLine(line, scopeBranchId));
  return {
    id: statement.id,
    tenantId: statement.tenantId,
    accountId: statement.accountId,
    account: `${statement.account.code} — ${statement.account.nameAr || statement.account.name}`,
    periodFrom: day(statement.periodFrom),
    periodTo: day(statement.periodTo),
    reference: statement.reference,
    status: statement.status,
    notes: statement.notes,
    importedBy: statement.importedBy.name,
    createdAt: statement.createdAt.toISOString(),
    updatedAt: statement.updatedAt.toISOString(),
    totals: reconciliationTotals(statement.lines),
    lines,
  };
}

/** يستخدمه مسار القراءة خارج المعاملة؛ يفرض نفس نطاق الفرع المفروض على التعديل. */
export async function loadBankStatementForActor(
  client: Pick<PrismaClient, "bankStatement">,
  tenantId: string,
  id: string,
  scopeBranchId?: string | null,
) {
  return client.bankStatement.findFirst({
    where: { id, tenantId, ...(scopeBranchId ? { branchId: scopeBranchId } : {}) },
    include: statementInclude,
  }).then((statement) => {
    if (!statement) throw err(404, "BANK_STATEMENT_NOT_FOUND");
    return statement;
  });
}

async function loadStatement(tx: Tx, tenantId: string, id: string, scopeBranchId?: string | null) {
  const statement = await tx.bankStatement.findFirst({
    where: { id, tenantId, ...(scopeBranchId ? { branchId: scopeBranchId } : {}) },
    include: statementInclude,
  });
  if (!statement) throw err(404, "BANK_STATEMENT_NOT_FOUND");
  return statement;
}

async function loadLine(
  tx: Tx,
  tenantId: string,
  id: string,
  scopeBranchId?: string | null,
  expectedStatementId?: string,
) {
  const line = await tx.bankStatementLine.findFirst({
    where: {
      id,
      statement: {
        tenantId,
        ...(expectedStatementId ? { id: expectedStatementId } : {}),
        ...(scopeBranchId ? { branchId: scopeBranchId } : {}),
      },
    },
    include: { ...lineInclude, statement: { select: { id: true, tenantId: true, accountId: true, status: true } } },
  });
  if (!line) throw err(404, "BANK_STATEMENT_LINE_NOT_FOUND");
  return line;
}

function requireEditable(status: string) {
  if (status !== "IMPORTED") throw err(409, "BANK_STATEMENT_LOCKED");
}

/** استيراد كشف بنك: لا يُنشئ أي قيد محاسبي، ويبقى قابلاً للمطابقة اليدوية فقط. */
export async function importBankStatementTx(
  tx: Tx,
  input: ImportBankStatementInput,
  actor: BankActor,
  audit: RequestContext,
) {
  if (!actor.branchId) throw err(422, "BANK_STATEMENT_BRANCH_REQUIRED");
  if (input.rows.length === 0) throw err(422, "BANK_STATEMENT_EMPTY");
  if (input.rows.some((row, index) => row.lineNumber !== index + 1)) {
    throw err(422, "BANK_STATEMENT_LINE_NUMBER_INVALID");
  }
  if (input.rows.some((row) => !Number.isFinite(row.amount) || Math.abs(row.amount) > 999_999_999_999.99)) {
    throw err(422, "BANK_STATEMENT_AMOUNT_INVALID");
  }
  if (input.rows.length > BANK_IMPORT_LIMITS.maxRows) throw err(422, "BANK_STATEMENT_TOO_LARGE");
  if (input.periodFrom.getTime() > input.periodTo.getTime()) throw err(422, "BANK_STATEMENT_PERIOD_INVALID");
  const from = day(input.periodFrom);
  const to = day(input.periodTo);
  if (input.rows.some((row) => row.bookingDate < from || row.bookingDate > to)) {
    throw err(422, "BANK_STATEMENT_DATE_OUT_OF_PERIOD");
  }

  const account = await tx.account.findFirst({
    where: { id: input.accountId, tenantId: actor.tenantId, isActive: true },
    select: { id: true, code: true, name: true, nameAr: true, type: true, nature: true },
  });
  if (!account || !accountKinds(account).includes("BANK")) throw err(422, "BANK_ACCOUNT_INVALID");

  const created = await tx.bankStatement.create({
    data: {
      tenantId: actor.tenantId,
      branchId: actor.branchId,
      accountId: account.id,
      periodFrom: input.periodFrom,
      periodTo: input.periodTo,
      reference: input.reference?.trim() || null,
      notes: input.notes?.trim() || null,
      importedById: actor.id,
      lines: {
        create: input.rows.map((row) => ({
          lineNumber: row.lineNumber,
          bookingDate: new Date(`${row.bookingDate}T00:00:00Z`),
          description: row.description,
          amount: row.amount,
          reference: row.reference,
          currency: row.currency,
        })),
      },
    },
  });
  await logTxEvent(
    tx,
    auditInput(audit, "BANK_STATEMENT_IMPORTED", actor.tenantId, `${created.id} (${input.rows.length} سطر)`),
  );
  return serializeBankStatement(await loadStatement(tx, actor.tenantId, created.id, actor.scopeBranchId), actor.scopeBranchId);
}

/** يقترح سندات بمطابقة المبلغ والتاريخ داخل نافذة، دون أن يُثبّت أي مطابقة. */
export async function suggestBankMatchesTx(
  tx: Tx,
  tenantId: string,
  lineId: string,
  actor: BankActor,
) {
  const line = await loadLine(tx, tenantId, lineId, actor.scopeBranchId, actor.expectedStatementId);
  const vouchers = await tx.voucher.findMany({
    where: {
      tenantId,
      status: "POSTED",
      accountKind: "BANK",
      accountId: line.statement.accountId,
      ...(actor.scopeBranchId ? { branchId: actor.scopeBranchId } : {}),
      bankStatementLines: { none: {} },
    },
    select: { id: true, number: true, date: true, partyName: true, reference: true, amount: true, type: true },
    orderBy: { date: "desc" },
    take: 2000,
  });
  const candidates: MatchableVoucher[] = vouchers.map((voucher) => ({
    id: voucher.id,
    number: voucher.number,
    date: day(voucher.date),
    partyName: voucher.partyName,
    reference: voucher.reference,
    signedAmount: round2(voucherSignedAmount(voucher)),
  }));
  return suggestMatches(
    {
      amount: Number(line.amount),
      bookingDate: day(line.bookingDate),
      description: line.description,
      reference: line.reference,
    },
    candidates,
  );
}

/** تأكيد بشري لمطابقة سطر بسند واحد؛ المبلغ والفرع يجب أن يتطابقا تماماً. */
export async function matchBankLineTx(
  tx: Tx,
  tenantId: string,
  lineId: string,
  voucherId: string,
  actor: BankActor,
  audit: RequestContext,
) {
  const line = await loadLine(tx, tenantId, lineId, actor.scopeBranchId, actor.expectedStatementId);
  await lockStatement(tx, tenantId, line.statement.id);
  const fresh = await loadLine(tx, tenantId, lineId, actor.scopeBranchId, actor.expectedStatementId);
  requireEditable(fresh.statement.status);
  if (fresh.status !== "UNMATCHED") throw err(409, "BANK_LINE_NOT_UNMATCHED");

  const voucher = await tx.voucher.findFirst({
    where: {
      id: voucherId,
      tenantId,
      status: "POSTED",
      accountKind: "BANK",
      accountId: fresh.statement.accountId,
      ...(actor.scopeBranchId ? { branchId: actor.scopeBranchId } : {}),
    },
    select: { id: true, number: true, date: true, amount: true, type: true, branchId: true, bankStatementLines: { select: { id: true } } },
  });
  if (!voucher) throw err(422, "BANK_VOUCHER_INVALID");
  // التحقق من المبلغ والتاريخ أولاً حتى لا يُخفى سبب الرفض خلف «مطابق مسبقاً».
  if (round2(voucherSignedAmount(voucher)) !== round2(Number(fresh.amount))) {
    throw err(422, "BANK_MATCH_AMOUNT_MISMATCH");
  }
  const days = Math.abs(Date.parse(`${day(voucher.date)}T00:00:00Z`) - fresh.bookingDate.getTime()) / 86_400_000;
  if (days > BANK_IMPORT_LIMITS.matchToleranceDays) throw err(422, "BANK_MATCH_DATE_OUT_OF_RANGE");
  if (voucher.bankStatementLines.length > 0) throw err(409, "BANK_VOUCHER_ALREADY_MATCHED");

  await tx.bankStatementLine.update({
    where: { id: lineId },
    data: { status: "MATCHED", matchedVoucherId: voucher.id, matchedById: actor.id, matchedAt: new Date(), ignoreReason: null },
  });
  await logTxEvent(
    tx,
    auditInput(audit, "BANK_LINE_MATCHED", tenantId, `${lineId} ← ${voucher.number}`),
  );
  return serializeBankStatement(await loadStatement(tx, tenantId, fresh.statement.id, actor.scopeBranchId), actor.scopeBranchId);
}

export async function unmatchBankLineTx(
  tx: Tx,
  tenantId: string,
  lineId: string,
  actor: BankActor,
  audit: RequestContext,
) {
  const line = await loadLine(tx, tenantId, lineId, actor.scopeBranchId, actor.expectedStatementId);
  await lockStatement(tx, tenantId, line.statement.id);
  const fresh = await loadLine(tx, tenantId, lineId, actor.scopeBranchId, actor.expectedStatementId);
  requireEditable(fresh.statement.status);
  if (fresh.status !== "MATCHED") throw err(409, "BANK_LINE_NOT_MATCHED");
  await tx.bankStatementLine.update({
    where: { id: lineId },
    data: { status: "UNMATCHED", matchedVoucherId: null, matchedById: null, matchedAt: null },
  });
  await logTxEvent(tx, auditInput(audit, "BANK_LINE_UNMATCHED", tenantId, lineId));
  return serializeBankStatement(await loadStatement(tx, tenantId, fresh.statement.id, actor.scopeBranchId), actor.scopeBranchId);
}

export async function ignoreBankLineTx(
  tx: Tx,
  tenantId: string,
  lineId: string,
  reason: string,
  actor: BankActor,
  audit: RequestContext,
) {
  const line = await loadLine(tx, tenantId, lineId, actor.scopeBranchId, actor.expectedStatementId);
  await lockStatement(tx, tenantId, line.statement.id);
  const fresh = await loadLine(tx, tenantId, lineId, actor.scopeBranchId, actor.expectedStatementId);
  requireEditable(fresh.statement.status);
  if (fresh.status !== "UNMATCHED") throw err(409, "BANK_LINE_NOT_UNMATCHED");
  await tx.bankStatementLine.update({
    where: { id: lineId },
    data: { status: "IGNORED", ignoreReason: reason.slice(0, 300) },
  });
  await logTxEvent(tx, auditInput(audit, "BANK_LINE_IGNORED", tenantId, lineId));
  return serializeBankStatement(await loadStatement(tx, tenantId, fresh.statement.id, actor.scopeBranchId), actor.scopeBranchId);
}

/** إقرار نهائي بالتسوية؛ الفروق غير المطابقة مسموح بها بشرط سبب مسجّل. */
export async function finalizeBankStatementTx(
  tx: Tx,
  tenantId: string,
  id: string,
  notes: string | null,
  actor: BankActor,
  audit: RequestContext,
) {
  await lockStatement(tx, tenantId, id);
  const statement = await loadStatement(tx, tenantId, id, actor.scopeBranchId);
  requireEditable(statement.status);
  const unmatched = statement.lines.filter((line) => line.status === "UNMATCHED").length;
  if (unmatched > 0 && !notes?.trim()) throw err(422, "BANK_STATEMENT_NOTES_REQUIRED");
  await tx.bankStatement.update({
    where: { id },
    data: { status: "RECONCILED", notes: notes?.trim() || statement.notes },
  });
  await logTxEvent(
    tx,
    auditInput(audit, "BANK_STATEMENT_RECONCILED", tenantId, `${id} مع ${unmatched} سطر غير مطابق`),
  );
  return serializeBankStatement(await loadStatement(tx, tenantId, id, actor.scopeBranchId), actor.scopeBranchId);
}

/** إلغاء بلا حذف: يمنع أي مطابقة جديدة ويبقي السجل للمراجعة. */
export async function cancelBankStatementTx(
  tx: Tx,
  tenantId: string,
  id: string,
  reason: string,
  actor: BankActor,
  audit: RequestContext,
) {
  await lockStatement(tx, tenantId, id);
  const statement = await loadStatement(tx, tenantId, id, actor.scopeBranchId);
  if (statement.status === "CANCELLED") throw err(409, "BANK_STATEMENT_LOCKED");
  await tx.bankStatement.update({
    where: { id },
    data: { status: "CANCELLED", notes: `${statement.notes ?? ""}\nإلغاء: ${reason.slice(0, 300)}`.trim().slice(0, 2000) },
  });
  await logTxEvent(tx, auditInput(audit, "BANK_STATEMENT_CANCELLED", tenantId, id));
  return serializeBankStatement(await loadStatement(tx, tenantId, id, actor.scopeBranchId), actor.scopeBranchId);
}
