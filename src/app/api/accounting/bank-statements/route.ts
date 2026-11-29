import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { BANK_IMPORT_LIMITS } from "@/lib/accounting/bank-statement";
import { requireBankReconciler, requireBankViewer } from "@/lib/accounting/bank-access";
import {
  importBankStatementTx,
  serializeBankStatement,
  statementInclude,
} from "@/lib/accounting/bank-reconciliation-core";
import { accountKinds } from "@/lib/accounting/voucher-accounts";
import { readIdempotencyKey, withIdempotency } from "@/lib/idempotency";
import { prisma } from "@/lib/prisma";
import { requestContext } from "@/lib/security/audit";
import { assertOwned } from "@/lib/tenant";

const daySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "التاريخ غير صالح")
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, "التاريخ غير صالح");

const rowSchema = z.object({
  lineNumber: z.number().int().positive(),
  bookingDate: daySchema,
  description: z.string().trim().min(1).max(500),
  amount: z.number().finite(),
  reference: z.string().trim().max(120).nullable().optional(),
  currency: z.string().trim().length(3).toUpperCase().default("SAR"),
});

const importSchema = z.object({
  accountId: z.string().uuid(),
  periodFrom: daySchema,
  periodTo: daySchema,
  reference: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  rows: z.array(rowSchema).min(1).max(BANK_IMPORT_LIMITS.maxRows),
  idempotencyKey: z.string().min(8).max(120).optional(),
});

function validationError(error: z.ZodError) {
  const message = error.issues.map((issue) => issue.message).filter((item, index, all) => all.indexOf(item) === index).join("، ");
  return NextResponse.json({ error: message || "بيانات الكشف غير صالحة", details: error.flatten() }, { status: 422 });
}

/** GET /api/accounting/bank-statements — كشوف البنك داخل نطاق الفرع + الحسابات البنكية المتاحة */
export async function GET(request: Request) {
  try {
    const { user, scopeBranchId } = await requireBankViewer(request);
    const statements = await prisma.bankStatement.findMany({
      where: { tenantId: user.tenantId, ...(scopeBranchId ? { branchId: scopeBranchId } : {}) },
      include: statementInclude,
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    const accounts = await prisma.account.findMany({
      where: { tenantId: user.tenantId, isActive: true },
      select: { id: true, code: true, name: true, nameAr: true },
      orderBy: { code: "asc" },
    });
    return NextResponse.json({
      statements: statements.map((statement) => serializeBankStatement(statement, scopeBranchId)),
      accounts: accounts
        .map((account) => ({ ...account, kinds: accountKinds(account) }))
        .filter((account) => account.kinds.includes("BANK")),
    });
  } catch (error) {
    return apiError(error);
  }
}

/** POST /api/accounting/bank-statements — استيراد كشف؛ لا يُنشئ أي قيد محاسبي */
export async function POST(request: Request) {
  try {
    const { user, actor } = await requireBankReconciler();
    const parsed = importSchema.safeParse(await request.json());
    if (!parsed.success) return validationError(parsed.error);
    const body = parsed.data;
    await assertOwned(user.tenantId, { account: [body.accountId] });
    const audit = await requestContext();
    const { value: statement, replayed } = await prisma.$transaction(async (tx) =>
      withIdempotency(tx, user.tenantId, readIdempotencyKey(body.idempotencyKey), "bankStatement.import", async () =>
        importBankStatementTx(
          tx,
          {
            accountId: body.accountId,
            periodFrom: new Date(`${body.periodFrom}T00:00:00Z`),
            periodTo: new Date(`${body.periodTo}T00:00:00Z`),
            reference: body.reference,
            notes: body.notes,
            rows: body.rows.map((row) => ({ ...row, reference: row.reference ?? null })),
          },
          actor,
          audit,
        ),
      ),
    );
    return NextResponse.json(statement, { status: replayed ? 200 : 201 });
  } catch (error) {
    return apiError(error);
  }
}
