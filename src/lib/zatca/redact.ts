import type { SubmitResult } from "./client";

/**
 * استجابة بوابة ZATCA قد تحمل CSID/Secret داخل نص JSON الخام.
 * لا تُعاد هذه الاستجابة للمتصفح ولا تُخزَّن كما هي؛ نُخرج فقط حقولاً مسموحاً بها.
 */
export type PublicZatcaResult = {
  ok: boolean;
  status: number;
  accepted: boolean;
  code: string | null;
  message: string;
};

const text = (value: unknown, max: number): string | null =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;

export function publicZatcaResult(result: SubmitResult): PublicZatcaResult {
  let code: string | null = null;
  let message: string | null = null;
  try {
    const parsed: unknown = JSON.parse(result.body);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const body = parsed as Record<string, unknown>;
      code = text(body.code, 80);
      message = text(body.message, 300) ?? text(body.status, 120);
    }
  } catch {
    /* نص غير JSON: لا نُعيده أبداً */
  }
  return {
    ok: result.ok,
    status: result.status,
    accepted: result.accepted === true,
    code,
    message: message ?? "استجابة غير قابلة للقراءة من بوابة ZATCA",
  };
}
