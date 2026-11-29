import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { requireBankReconciler } from "@/lib/accounting/bank-access";
import { BANK_IMPORT_LIMITS, parseBankStatementCsv } from "@/lib/accounting/bank-statement";

export const runtime = "nodejs";

const schema = z.object({
  text: z.string().min(1, "الملف فارغ").max(BANK_IMPORT_LIMITS.maxBytes, "الملف أكبر من الحد المسموح"),
});

/** POST /api/accounting/bank-statements/parse — معاينة CSV قبل الاستيراد، بلا أي كتابة */
export async function POST(request: Request) {
  try {
    await requireBankReconciler();
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) {
      const message = parsed.error.issues.map((issue) => issue.message).join("، ");
      return NextResponse.json({ error: message || "الملف غير صالح" }, { status: 422 });
    }
    const result = parseBankStatementCsv(parsed.data.text);
    return NextResponse.json({
      header: result.header,
      rows: result.rows,
      errors: result.errors,
      warnings: result.warnings,
      accepted: result.errors.length === 0 && result.rows.length > 0,
    });
  } catch (error) {
    return apiError(error);
  }
}
