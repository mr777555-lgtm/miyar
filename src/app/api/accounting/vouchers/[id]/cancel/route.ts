import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { cancelVoucher } from "@/lib/accounting/vouchers";
import { requireAuth } from "@/lib/rbac";
import { requestContext } from "@/lib/security/audit";

type Params = { params: Promise<{ id: string }> };

const cancelSchema = z.object({
  reason: z.string().trim().max(500).nullable().optional(),
});

/** POST /api/accounting/vouchers/[id]/cancel — إلغاء بقيد عكسي، دون حذف السند */
export async function POST(request: Request, { params }: Params) {
  try {
    const user = await requireAuth(["ADMIN", "ACCOUNTANT"], { capability: "accounting.manage" });
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const parsed = cancelSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "سبب الإلغاء طويل جداً" }, { status: 422 });

    const audit = await requestContext();
    const result = await cancelVoucher(user.tenantId, id, parsed.data.reason ?? null, audit);
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}
