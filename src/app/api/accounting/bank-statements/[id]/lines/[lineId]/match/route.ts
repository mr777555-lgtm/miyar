import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { bankActor, requireBankReconciler } from "@/lib/accounting/bank-access";
import { matchBankLineTx } from "@/lib/accounting/bank-reconciliation-core";
import { prisma } from "@/lib/prisma";
import { requestContext } from "@/lib/security/audit";

const schema = z.object({ voucherId: z.string().uuid() });

type Params = { params: Promise<{ id: string; lineId: string }> };

/** POST …/lines/[lineId]/match — تأكيد بشري واحد لربط السطر بسند بنكي */
export async function POST(request: Request, { params }: Params) {
  try {
    const { user, scopeBranchId } = await requireBankReconciler();
    const { id: statementId, lineId } = await params;
    for (const value of [statementId, lineId]) {
      if (!z.string().uuid().safeParse(value).success) throw new Error("BANK_STATEMENT_LINE_NOT_FOUND");
    }
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "معرّف السند غير صالح" }, { status: 422 });
    const audit = await requestContext();
    const statement = await prisma.$transaction((tx) =>
      matchBankLineTx(
        tx,
        user.tenantId,
        lineId,
        parsed.data.voucherId,
        bankActor(user, scopeBranchId, statementId),
        audit,
      ),
    );
    return NextResponse.json(statement);
  } catch (error) {
    return apiError(error);
  }
}
