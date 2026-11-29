import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { bankActor, requireBankReconciler } from "@/lib/accounting/bank-access";
import { unmatchBankLineTx } from "@/lib/accounting/bank-reconciliation-core";
import { prisma } from "@/lib/prisma";
import { requestContext } from "@/lib/security/audit";

type Params = { params: Promise<{ id: string; lineId: string }> };

/** POST …/lines/[lineId]/unmatch — فك المطابقة مع بقاء السند والقيد كما هما */
export async function POST(_request: Request, { params }: Params) {
  try {
    const { user, scopeBranchId } = await requireBankReconciler();
    const { id: statementId, lineId } = await params;
    for (const value of [statementId, lineId]) {
      if (!z.string().uuid().safeParse(value).success) throw new Error("BANK_STATEMENT_LINE_NOT_FOUND");
    }
    const audit = await requestContext();
    const statement = await prisma.$transaction((tx) =>
      unmatchBankLineTx(tx, user.tenantId, lineId, bankActor(user, scopeBranchId, statementId), audit),
    );
    return NextResponse.json(statement);
  } catch (error) {
    return apiError(error);
  }
}
