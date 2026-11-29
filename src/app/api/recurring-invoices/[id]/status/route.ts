import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { readIdempotencyKey, withIdempotency } from "@/lib/idempotency";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { setRecurringTemplateStatusTx, type RecurringActor } from "@/lib/recurring-core";
import { findScopedRecurringTemplate } from "@/lib/recurring-scope";
import { requestContext } from "@/lib/security/audit";

type Params = { params: Promise<{ id: string }> };

const schema = z.object({
  action: z.enum(["PAUSED", "ACTIVE", "CANCELLED"]),
  idempotencyKey: z.string().min(8).max(120).optional(),
});

/** POST /api/recurring-invoices/:id/status — إيقاف مؤقت/استئناف/إلغاء بلا حذف */
export async function POST(request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "invoices.create" });
    const { id } = await params;
    await findScopedRecurringTemplate(user, id);
    const parsed = schema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: "إجراء غير صالح" }, { status: 422 });
    const idemKey = readIdempotencyKey(parsed.data.idempotencyKey ?? request.headers.get("idempotency-key"));
    const audit = await requestContext();
    const actor: RecurringActor = {
      id: user.id,
      tenantId: user.tenantId,
      branchId: user.branchId,
      isPlatformAdmin: user.isPlatformAdmin,
    };
    const { value, replayed } = await prisma.$transaction((tx) =>
      withIdempotency(tx, user.tenantId, idemKey, "recurringTemplate.status", () =>
        setRecurringTemplateStatusTx(tx, user.tenantId, id, parsed.data.action, actor, audit),
      ),
    );
    return NextResponse.json({ ...value, replayed }, { status: replayed ? 200 : 201 });
  } catch (error) {
    return apiError(error);
  }
}
