import assert from "node:assert/strict";
import {
  canonicalClosePayload,
  posSessionFingerprint,
  sessionDifference,
  validateCloseAssertion,
  verifyPosSessionFingerprint,
  type PosSessionClosePayload,
} from "../src/lib/pos/session-closure";

async function main() {
  process.env.POS_SESSION_HMAC_SECRET = "test-only-hmac-secret";

  const payload: PosSessionClosePayload = {
    tenantId: "11111111-1111-4111-8111-111111111111",
    branchId: "22222222-2222-4222-8222-222222222222",
    userId: "33333333-3333-4333-8333-333333333333",
    number: "POS-2026-00001",
    businessDate: "2026-11-26",
    openedAt: "2026-11-26T07:00:00.000Z",
    closedAt: "2026-11-26T15:00:00.000Z",
    declaredCash: 1150.1,
    expectedOpening: 100,
    expectedInflow: 1100,
    expectedOutflow: 49.9,
    expectedClosing: 1150.1,
    difference: 0,
    differenceReason: null,
    statementEntries: 7,
  };

  const fingerprint = posSessionFingerprint(payload);
  assert.match(fingerprint, /^[0-9a-f]{64}$/);
  assert.equal(fingerprint, posSessionFingerprint(payload), "البصمة حتمية");
  assert.equal(verifyPosSessionFingerprint(payload, fingerprint), true);
  assert.equal(verifyPosSessionFingerprint(payload, fingerprint.toUpperCase()), false);
  assert.equal(verifyPosSessionFingerprint(payload, null), false);

  const tampered = { ...payload, declaredCash: 1150.11 };
  assert.notEqual(canonicalClosePayload(payload), canonicalClosePayload(tampered));
  assert.equal(verifyPosSessionFingerprint(tampered, fingerprint), false);

  // فرق الفاتورة يُحسب بمنزلتين دون طفو عشري.
  assert.equal(sessionDifference(1150.105, 1150.1), 0.01);
  assert.equal(sessionDifference(100, 100), 0);

  assert.equal(validateCloseAssertion(100, 100), "OK");
  assert.equal(validateCloseAssertion(99.5, 100), "REASON_REQUIRED");
  assert.equal(validateCloseAssertion(99.5, 100, "   "), "REASON_REQUIRED");
  assert.equal(validateCloseAssertion(99.5, 100, "سند صرف نسي"), "OK");
  assert.equal(validateCloseAssertion(-1, 100, "سبب ما"), "INVALID_AMOUNT");

  console.log("✅ POS session: بصمة HMAC حتمية + مطابقة الكشف + إقرار الفرق");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
