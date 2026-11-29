import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { bankActor, requireBankReconciler } from "@/lib/accounting/bank-access";
import { cancelBankStatementTx } from "@/lib/accounting/bank-reconciliation-core";
import { prisma } from "@/lib/prisma";
import { requestContext } from "@/lib/security/audit";

const schema = z.object({ reason: z.string().trim().min(5, "سبب الإلغاء قصير جداً").max(300) });

type Params = { params: Promise<{ id: string }> };

/** POST …/[id]/cancel — إلغاء بلا حذف؛ يمنع أي مطابقة لاحقة */
export async function POST(request: Request, { params }: Params) {
  try {
    const { user, scopeBranchId } = await requireBankReconciler();
    const { id } = await params;
    if (!z.string().uuid().safeParse(id).success) throw new Error("BANK_STATEMENT_NOT_FOUND");
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || "سبب الإلغاء غير صالح" }, { status: 422 });
    const audit = await requestContext();
    const statement = await prisma.$transaction((tx) =>
      cancelBankStatementTx(tx, user.tenantId, id, parsed.data.reason, bankActor(user, scopeBranchId), audit),
    );
    return NextResponse.json(statement);
  } catch (error) {
    return apiError(error);
  }
}
