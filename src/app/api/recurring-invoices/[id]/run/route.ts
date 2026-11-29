import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { requestRecurringRunTx, type RecurringActor } from "@/lib/recurring-core";
import { findScopedRecurringTemplate } from "@/lib/recurring-scope";
import { requestContext } from "@/lib/security/audit";
import { isoDay, todayUtc } from "@/lib/recurring";
import { requestRecurringRunSchema } from "@/validators/recurring";
import { readIdempotencyKey, withIdempotency } from "@/lib/idempotency";

type Params = { params: Promise<{ id: string }> };

/** POST /api/recurring-invoices/:id/run — طلب إصدار للموعد المستحق، يبقى معلّقاً للاعتماد */
export async function POST(request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "invoices.create" });
    const { id } = await params;
    await findScopedRecurringTemplate(user, id);
    const parsed = requestRecurringRunSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: "بيانات الطلب غير صالحة" }, { status: 422 });

    const template = await prisma.recurringInvoiceTemplate.findFirstOrThrow({
      where: { id, tenantId: user.tenantId },
      select: { nextIssueDate: true },
    });
    // المفتاح مشتق من القالب والموعد: لا يمكن لعميل إرسال تواريخ متعددة لنفس الاستحقاق.
    const derivedKey = `${id}:${isoDay(template.nextIssueDate)}:${isoDay(todayUtc())}`;
    const idemKey = readIdempotencyKey(parsed.data.idempotencyKey ?? request.headers.get("idempotency-key") ?? derivedKey);
    const audit = await requestContext();
    const actor: RecurringActor = {
      id: user.id,
      tenantId: user.tenantId,
      branchId: user.branchId,
      isPlatformAdmin: user.isPlatformAdmin,
    };
    const { value, replayed } = await prisma.$transaction((tx) =>
      withIdempotency(tx, user.tenantId, idemKey, "recurringRun.request", () =>
        requestRecurringRunTx(tx, user.tenantId, id, actor, audit),
      ),
    );
    return NextResponse.json({ ...value, replayed }, { status: replayed ? 200 : 201 });
  } catch (error) {
    return apiError(error);
  }
}
