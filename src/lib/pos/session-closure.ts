import { createHmac, timingSafeEqual } from "node:crypto";
import { round2 } from "../utils";

/** بيانات الإقرار التي تُوقَّع ولا تُخزَّن كلمة المرور معها أبداً */
export type PosSessionClosePayload = {
  tenantId: string;
  branchId: string;
  userId: string;
  number: string;
  businessDate: string;
  openedAt: string;
  closedAt: string;
  declaredCash: number;
  expectedOpening: number;
  expectedInflow: number;
  expectedOutflow: number;
  expectedClosing: number;
  difference: number;
  differenceReason: string | null;
  statementEntries: number;
};

export type CloseValidation = "OK" | "INVALID_AMOUNT" | "REASON_REQUIRED";

/** الفرق بين العدّ الفعلي والكشف المحسوب — دائماً بمنزلتين عشريتين */
export function sessionDifference(declaredCash: number, expectedClosing: number): number {
  return round2(round2(declaredCash) - round2(expectedClosing));
}

/** فرق غير صفري يحتاج سبباً مكتوباً؛ الغياب لا يُقبل صامتاً */
export function validateCloseAssertion(
  declaredCash: number,
  expectedClosing: number,
  differenceReason?: string | null,
): CloseValidation {
  if (!Number.isFinite(declaredCash) || round2(declaredCash) < 0) return "INVALID_AMOUNT";
  const difference = sessionDifference(declaredCash, expectedClosing);
  if (difference !== 0 && (!differenceReason || differenceReason.trim().length < 3)) {
    return "REASON_REQUIRED";
  }
  return "OK";
}

/** تمثيل حتمي (canonical) — ترتيب المفاتيح ثابت والأرقام نصوص بمنزلتين */
export function canonicalClosePayload(payload: PosSessionClosePayload): string {
  const money = (value: number) => round2(value).toFixed(2);
  return JSON.stringify({
    tenantId: payload.tenantId,
    branchId: payload.branchId,
    userId: payload.userId,
    number: payload.number,
    businessDate: payload.businessDate,
    openedAt: payload.openedAt,
    closedAt: payload.closedAt,
    declaredCash: money(payload.declaredCash),
    expectedOpening: money(payload.expectedOpening),
    expectedInflow: money(payload.expectedInflow),
    expectedOutflow: money(payload.expectedOutflow),
    expectedClosing: money(payload.expectedClosing),
    difference: money(payload.difference),
    differenceReason: payload.differenceReason?.trim() || null,
    statementEntries: payload.statementEntries,
  });
}

function hmac(payload: PosSessionClosePayload): Buffer {
  const secret = process.env.POS_SESSION_HMAC_SECRET;
  if (!secret) throw new Error("POS_SESSION_SECRET_MISSING");
  return createHmac("sha256", secret).update(canonicalClosePayload(payload)).digest();
}

/** بصمة HMAC-SHA256 سداسية عشرية بطول 64 حرفاً */
export function posSessionFingerprint(payload: PosSessionClosePayload): string {
  return hmac(payload).toString("hex");
}

/** تحقق بمقارنة ثابتة الزمن — لا يكشف تطابقاً جزئياً */
export function verifyPosSessionFingerprint(
  payload: PosSessionClosePayload,
  fingerprint: string | null | undefined,
): boolean {
  if (!fingerprint || !/^[0-9a-f]{64}$/.test(fingerprint)) return false;
  const expected = hmac(payload);
  const actual = Buffer.from(fingerprint, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
