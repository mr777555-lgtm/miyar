import type { PosSession } from "@prisma/client";
import type { CashStatement } from "../accounting/cash-statement";
import { round2 } from "../utils";
import {
  verifyPosSessionFingerprint,
  type PosSessionClosePayload,
} from "./session-closure";

type NumericLike = number | string | { toNumber(): number } | null | undefined;

function money(value: NumericLike): number {
  if (value == null) return 0;
  if (typeof value === "number") return round2(value);
  if (typeof value === "string") return round2(Number(value) || 0);
  return round2(value.toNumber());
}

/** من الجلسة + الكشف المحفوظين إلى الحمولة الحتمية نفسها المستخدمة وقت الختام */
export function sessionClosePayload(
  session: PosSession,
  statement?: Pick<CashStatement, "opening" | "inflow" | "outflow" | "closing" | "totalCount">,
): PosSessionClosePayload {
  return {
    tenantId: session.tenantId,
    branchId: session.branchId,
    userId: session.userId,
    number: session.number,
    businessDate: session.businessDate,
    openedAt: session.openedAt.toISOString(),
    closedAt: (session.closedAt ?? new Date(0)).toISOString(),
    declaredCash: money(session.declaredCash),
    expectedOpening: statement ? round2(statement.opening) : money(session.expectedOpening),
    expectedInflow: statement ? round2(statement.inflow) : money(session.expectedInflow),
    expectedOutflow: statement ? round2(statement.outflow) : money(session.expectedOutflow),
    expectedClosing: statement ? round2(statement.closing) : money(session.expectedClosing),
    difference: money(session.difference),
    differenceReason: session.differenceReason,
    statementEntries: session.statementEntries ?? statement?.totalCount ?? 0,
  };
}

/** إعادة التحقق من البصمة عند قراءة الإقرار لاحقاً */
export function storedFingerprintValid(session: PosSession): boolean {
  if (session.status !== "CLOSED") return false;
  return verifyPosSessionFingerprint(sessionClosePayload(session), session.fingerprint);
}
