import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { requireAuth } from "@/lib/rbac";
import { submitInvoiceToZatca } from "@/lib/zatca/submit";

const schema = z.object({
  invoiceId: z.string().uuid(),
  /** استخدام التخليص بدل الإبلاغ للفواتير الضريبية */
  clearance: z.boolean().optional(),
});

/** POST /api/zatca/reporting — إرسال الفاتورة إلى بوابة ZATCA */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(["ADMIN", "ACCOUNTANT"], { capability: "invoices.clearance" });
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 422 });
    }

    const outcome = await submitInvoiceToZatca(user, parsed.data.invoiceId, parsed.data.clearance);
    if (!outcome.ok) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }
    return NextResponse.json(outcome.result, { status: outcome.result.ok ? 200 : 502 });
  } catch (error) {
    return apiError(error);
  }
}
