/**
 * قاعدة منع الإرسال المزدوج إلى ZATCA.
 * أي محاولة سابقة غير مرفوضة صراحةً تُعد في حكم مجهولة النتيجة: لا إعادة إرسال آلي.
 * المرفوض فقط (REJECTED) هو الذي يسمح بمحاولة جديدة.
 */
export type SubmissionDecision = "ALLOW" | "ALREADY" | "IN_DOUBT";
export type SubmissionStage = "REPORTING" | "CLEARANCE";

/** المرحلة تُشتق دائماً من نوع الفاتورة المخزّن، لا من أي حقل يرسله العميل. */
export function submissionStageFor(invoiceType: string): SubmissionStage {
  return invoiceType.startsWith("STANDARD") ? "CLEARANCE" : "REPORTING";
}

export function submissionDecision(
  rows: ReadonlyArray<{ status?: string | null }>,
): SubmissionDecision {
  const statuses = rows.map((row) => row.status);
  if (statuses.includes("ACCEPTED")) return "ALREADY";
  if (statuses.some((status) => status !== "REJECTED")) return "IN_DOUBT";
  return "ALLOW";
}

/**
 * استجابة 5xx لا تعني أن البوابة لم تستلم الفاتورة؛ تُسجَّل مجهولة النتيجة (ERROR)
 * بدل REJECTED حتى لا تُفتح محاولة إرسال جديدة تلقائياً.
 */
export function submissionOutcomeStatus(result: {
  accepted: boolean;
  status: number;
}): "ACCEPTED" | "REJECTED" | "ERROR" {
  if (result.accepted) return "ACCEPTED";
  if (result.status >= 500) return "ERROR";
  return "REJECTED";
}
