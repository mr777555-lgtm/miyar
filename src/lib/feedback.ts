/** قياس رضا داخلي بسؤالين + نسبة التوصية؛ أهداف مستمدة من منهجية G2 وليست تقييمات خارجية. */
export const EASE_TARGET = 4.3;
export const FIT_TARGET = 4.3;
export const RECOMMEND_TARGET = 85;

export type FeedbackRow = { ease: number; fit: number; recommend: boolean };

export function feedbackSummary(rows: FeedbackRow[]) {
  if (rows.length === 0) {
    return { responses: 0, easeAvg: null, fitAvg: null, recommendRate: null };
  }
  const average = (sum: number) => Math.round((sum / rows.length) * 100) / 100;
  const easeAvg = average(rows.reduce((sum, row) => sum + row.ease, 0));
  const fitAvg = average(rows.reduce((sum, row) => sum + row.fit, 0));
  const recommendRate = Math.round((rows.filter((row) => row.recommend).length / rows.length) * 10_000) / 100;
  return { responses: rows.length, easeAvg, fitAvg, recommendRate };
}

export function validateFeedback(input: unknown): FeedbackRow | null {
  if (!input || typeof input !== "object") return null;
  const value = input as Record<string, unknown>;
  const integer = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 5;
  if (!integer(value.ease) || !integer(value.fit) || typeof value.recommend !== "boolean") return null;
  return { ease: value.ease as number, fit: value.fit as number, recommend: value.recommend };
}
