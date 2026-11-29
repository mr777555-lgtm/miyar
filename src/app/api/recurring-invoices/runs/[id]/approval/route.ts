import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { readIdempotencyKey, withIdempotency } from "@/lib/idempotency";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import {
  approveRecurringRunTx,
  rejectRecurringRunTx,
  type RecurringActor,
} from "@/lib/recurring-core";
import { findScopedRecurringRun } from "@/lib/recurring-scope";
import { requestContext } from "@/lib/security/audit";

type Params = { params: Promise<{ id: string }> };

const schema = z.object({
  action: z.enum(["APPROVE", "REJECT"]),
  reason: z.string().min(1, "سبب الرفض مطلوب").max(300).optional(),
  idempotencyKey: z.string().min(8).max(120).optional(),
}).superRefine((data, ctx) => {
  if (data.action === "REJECT" && !data.reason) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["reason"], message: "سبب الرفض مطلوب" });
  }
});

/** POST /api/recurring-invoices/runs/:id/approval — الاعتماد النهائي يُصدر فاتورة ZATCA داخل معاملة واحدة */
export async function POST(request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "invoices.recurringApprove" });
    const { id } = await params;
    await findScopedRecurringRun(user, id);
    const parsed = schema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      const message = parsed.error.issues.map((issue) => issue.message).filter((m, i, a) => a.indexOf(m) === i).join("، ");
      return NextResponse.json({ error: message || "بيانات الاعتماد غير صالحة" }, { status: 422 });
    }
    const idemKey = readIdempotencyKey(parsed.data.idempotencyKey ?? request.headers.get("idempotency-key"));
    const audit = await requestContext();
    const actor: RecurringActor = {
      id: user.id,
      tenantId: user.tenantId,
      branchId: user.branchId,
      isPlatformAdmin: user.isPlatformAdmin,
    };
    const operation = parsed.data.action === "APPROVE" ? "recurringRun.approve" : "recurringRun.reject";
    const { value, replayed } = await prisma.$transaction((tx) =>
      withIdempotency(tx, user.tenantId, idemKey, operation, async () => {
        if (parsed.data.action === "APPROVE") {
          return approveRecurringRunTx(tx, user.tenantId, id, actor, audit);
        }
        return rejectRecurringRunTx(tx, user.tenantId, id, parsed.data.reason!, actor, audit);
      }),
    );
    return NextResponse.json({ ...value, replayed }, { status: replayed ? 200 : 201 });
  } catch (error) {
    return apiError(error);
  }
}
