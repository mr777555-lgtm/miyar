import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { bankActor, requireBankViewer } from "@/lib/accounting/bank-access";
import {
  loadBankStatementForActor,
  serializeBankStatement,
  suggestBankMatchesTx,
} from "@/lib/accounting/bank-reconciliation-core";
import { prisma } from "@/lib/prisma";

type Params = { params: Promise<{ id: string }> };

/** GET /api/accounting/bank-statements/[id]?lineId=... — كشف مع مقترحات سطر واحد عند طلبه */
export async function GET(request: Request, { params }: Params) {
  try {
    const { user, scopeBranchId } = await requireBankViewer(request);
    const { id } = await params;
    if (!z.string().uuid().safeParse(id).success) throw new Error("BANK_STATEMENT_NOT_FOUND");
    const rawLineId = new URL(request.url).searchParams.get("lineId");
    const statement = await loadBankStatementForActor(prisma, user.tenantId, id, scopeBranchId);
    let suggestions: unknown[] = [];
    if (rawLineId) {
      if (!z.string().uuid().safeParse(rawLineId).success) throw new Error("BANK_STATEMENT_LINE_NOT_FOUND");
      suggestions = await prisma.$transaction((tx) =>
        suggestBankMatchesTx(tx, user.tenantId, rawLineId, bankActor(user, scopeBranchId, id)),
      );
    }
    return NextResponse.json({ statement: serializeBankStatement(statement, scopeBranchId), suggestions });
  } catch (error) {
    return apiError(error);
  }
}
