import { compare } from "bcryptjs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { buildCashStatement } from "@/lib/accounting/cash-statement";
import { prisma } from "@/lib/prisma";
import {
  posSessionFingerprint,
  sessionDifference,
  validateCloseAssertion,
} from "@/lib/pos/session-closure";
import { requireAuth } from "@/lib/rbac";
import { round2 } from "@/lib/utils";
import { logSecurityEvent, logTxEvent } from "@/lib/security/audit";

type Params = { params: Promise<{ id: string }> };

const closeSchema = z.object({
  password: z.string().min(8).max(200),
  declaredCash: z.number().finite().min(0).max(100_000_000),
  differenceReason: z.string().trim().max(300).optional(),
});

/** ختام جلسة الكاشير: كلمة المرور + بصمة HMAC + سجل تدقيق في معاملة واحدة */
export async function POST(request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "pos.session.close" });
    const { id } = await params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json({ error: "معرّف الجلسة غير صالح" }, { status: 422 });
    }
    const parsed = closeSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: "بيانات الإقرار غير صالحة" }, { status: 422 });
    }

    const session = await prisma.posSession.findFirst({
      where: { id, tenantId: user.tenantId },
    });
    if (!session) throw new Error("POS_SESSION_NOT_FOUND");
    if (session.userId !== user.id || session.branchId !== user.branchId) {
      throw new Error("POS_SESSION_FORBIDDEN");
    }
    if (session.status !== "OPEN") throw new Error("POS_SESSION_ALREADY_CLOSED");

    const account = await prisma.user.findUnique({
      where: { id: user.id },
      select: { passwordHash: true },
    });
    if (!account || !(await compare(parsed.data.password, account.passwordHash))) {
      await logSecurityEvent({
        type: "POS_SESSION_PASSWORD_FAILED",
        severity: "warning",
        detail: `محاولة ختام جلسة بكلمة مرور خاطئة: ${session.number}`,
        source: "api",
        tenantId: user.tenantId,
      }).catch(() => {});
      throw new Error("POS_SESSION_PASSWORD_INVALID");
    }

    const statement = await buildCashStatement(user.tenantId, {
      branchId: session.branchId,
      userId: session.userId,
      accountKind: "CASH",
      from: session.businessDate,
      to: session.businessDate,
    });
    const expectedClosing = round2(statement.closing);
    const declaredCash = round2(parsed.data.declaredCash);
    const validation = validateCloseAssertion(declaredCash, expectedClosing, parsed.data.differenceReason);
    if (validation === "INVALID_AMOUNT") {
      return NextResponse.json({ error: "المبلغ المُقرَّب غير صالح" }, { status: 422 });
    }
    if (validation === "REASON_REQUIRED") {
      return NextResponse.json(
        { error: "الفرق بين العدّ والكشف يحتاج سبباً (3 أحرف على الأقل)", code: "POS_SESSION_REASON_REQUIRED" },
        { status: 422 },
      );
    }

    const difference = sessionDifference(declaredCash, expectedClosing);
    const closedAt = new Date().toISOString();
    const fingerprint = posSessionFingerprint({
      tenantId: session.tenantId,
      branchId: session.branchId,
      userId: session.userId,
      number: session.number,
      businessDate: session.businessDate,
      openedAt: session.openedAt.toISOString(),
      closedAt,
      declaredCash,
      expectedOpening: statement.opening,
      expectedInflow: statement.inflow,
      expectedOutflow: statement.outflow,
      expectedClosing,
      difference,
      differenceReason: parsed.data.differenceReason?.trim() || null,
      statementEntries: statement.totalCount,
    });

    const closed = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`pos-session:${id}`})::bigint)`;
      const fresh = await tx.posSession.findUnique({ where: { id } });
      if (!fresh || fresh.tenantId !== user.tenantId) throw new Error("POS_SESSION_NOT_FOUND");
      if (fresh.status !== "OPEN") throw new Error("POS_SESSION_ALREADY_CLOSED");

      const updated = await tx.posSession.update({
        where: { id },
        data: {
          status: "CLOSED",
          closedAt: new Date(closedAt),
          closedById: user.id,
          expectedOpening: round2(statement.opening),
          expectedInflow: round2(statement.inflow),
          expectedOutflow: round2(statement.outflow),
          expectedClosing,
          declaredCash,
          difference,
          differenceReason: parsed.data.differenceReason?.trim() || null,
          fingerprint,
          statementEntries: statement.totalCount,
        },
      });
      await logTxEvent(tx, {
        type: "POS_SESSION_CLOSED",
        severity: "warning",
        detail: `ختام جلسة ${session.number}: كشف ${expectedClosing.toFixed(2)} / عدّ ${declaredCash.toFixed(2)} / فرق ${difference.toFixed(2)} / بصمة ${fingerprint.slice(0, 16)}`,
        source: "api",
        tenantId: user.tenantId,
      });
      return updated;
    });

    return NextResponse.json({
      session: closed,
      statement: {
        opening: round2(statement.opening),
        inflow: round2(statement.inflow),
        outflow: round2(statement.outflow),
        net: round2(statement.net),
        closing: expectedClosing,
        totalCount: statement.totalCount,
      },
      fingerprintValid: true,
    });
  } catch (error) {
    return apiError(error);
  }
}
