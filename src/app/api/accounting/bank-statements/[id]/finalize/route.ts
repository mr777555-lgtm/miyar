import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { bankActor, requireBankReconciler } from "@/lib/accounting/bank-access";
import { finalizeBankStatementTx } from "@/lib/accounting/bank-reconciliation-core";
import { prisma } from "@/lib/prisma";
import { requestContext } from "@/lib/security/audit";

const schema = z.object({ notes: z.string().trim().max(2000).nullable().optional() });

type Params = { params: Promise<{ id: string }> };

/** POST …/[id]/finalize — إقرار التسوية؛ الفروق تحتاج سبباً مسجّلاً */
export async function POST(request: Request, { params }: Params) {
  try {
    const { user, scopeBranchId } = await requireBankReconciler();
    const { id } = await params;
    if (!z.string().uuid().safeParse(id).success) throw new Error("BANK_STATEMENT_NOT_FOUND");
    const parsed = schema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: "الملاحظات غير صالحة" }, { status: 422 });
    const audit = await requestContext();
    const statement = await prisma.$transaction((tx) =>
      finalizeBankStatementTx(tx, user.tenantId, id, parsed.data.notes ?? null, bankActor(user, scopeBranchId), audit),
    );
    return NextResponse.json(statement);
  } catch (error) {
    return apiError(error);
  }
}
