import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EASE_TARGET, FIT_TARGET, RECOMMEND_TARGET, feedbackSummary, validateFeedback } from "../src/lib/feedback";

function source(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

function main() {
  assert.deepEqual(feedbackSummary([]), { responses: 0, easeAvg: null, fitAvg: null, recommendRate: null });
  assert.deepEqual(
    feedbackSummary([
      { ease: 5, fit: 4, recommend: true },
      { ease: 4, fit: 4, recommend: false },
    ]),
    { responses: 2, easeAvg: 4.5, fitAvg: 4, recommendRate: 50 },
  );
  assert.equal(EASE_TARGET, 4.3);
  assert.equal(FIT_TARGET, 4.3);
  assert.equal(RECOMMEND_TARGET, 85);

  assert.deepEqual(validateFeedback({ ease: 4, fit: 5, recommend: true }), { ease: 4, fit: 5, recommend: true });
  for (const invalid of [
    null,
    { ease: 0, fit: 4, recommend: true },
    { ease: 6, fit: 4, recommend: true },
    { ease: 1.5, fit: 4, recommend: true },
    { ease: "4", fit: 4, recommend: true },
    { ease: 4, fit: 4 },
    { ease: 4, fit: 4, recommend: "yes" },
  ]) {
    assert.equal(validateFeedback(invalid), null, `ينبغي رفض: ${JSON.stringify(invalid)}`);
  }

  const post = source("src/app/api/feedback/route.ts");
  for (const pattern of [
    "WINDOW_DAYS = 90",
    "pg_advisory_xact_lock",
    'throw new Error("FEEDBACK_REPEATED")',
    "logTxAudit(",
    "requireAuth()",
  ]) {
    assert.match(post, new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `مفقود في API الرضا: ${pattern}`);
  }
  const summary = source("src/app/api/feedback/summary/route.ts");
  assert.match(summary, /feedbackSummary\(rows\)/);
  assert.match(summary, /take: MAX_ROWS/);
  assert.equal(summary.includes("name: true"), false, "ملخّص الرضا لا يعرض أسماء المستخدمين");
  assert.match(source("src/app/(dashboard)/dashboard/page.tsx"), /<FeedbackCard \/>/);

  const schema = source("prisma/schema.prisma");
  assert.match(schema, /model Feedback \{/);
  assert.match(schema, /@@index\(\[tenantId, createdAt\]\)/);
  assert.match(schema, /feedbacks\s+Feedback\[\]/);

  console.log("feedback-smoke: ok");
}

main();
