import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { readIdempotencyKey, withIdempotency } from "@/lib/idempotency";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { serializeRecurringTemplate } from "@/lib/recurring";
import {
  recurringTemplateInclude,
  updateRecurringTemplateTx,
  type RecurringActor,
} from "@/lib/recurring-core";
import { findScopedRecurringTemplate } from "@/lib/recurring-scope";
import { requestContext } from "@/lib/security/audit";
import { parsedRecurringTemplateInput, updateRecurringTemplateSchema } from "@/validators/recurring";

type Params = { params: Promise<{ id: string }> };

/** GET /api/recurring-invoices/:id */
export async function GET(_request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "invoices.view" });
    const { id } = await params;
    await findScopedRecurringTemplate(user, id);
    const template = await prisma.recurringInvoiceTemplate.findFirst({
      where: { id, tenantId: user.tenantId },
      include: recurringTemplateInclude,
    });
    if (!template) return NextResponse.json({ error: "قالب الفاتورة غير موجود" }, { status: 404 });
    return NextResponse.json({ template: serializeRecurringTemplate(template) });
  } catch (error) {
    return apiError(error);
  }
}

/** PATCH /api/recurring-invoices/:id — تعديل كامل يُبطل الاعتماد السابق */
export async function PATCH(request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "invoices.create" });
    const { id } = await params;
    await findScopedRecurringTemplate(user, id);
    const parsed = updateRecurringTemplateSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      const message = parsed.error.issues.map((issue) => issue.message).filter((m, i, a) => a.indexOf(m) === i).join("، ");
      return NextResponse.json({ error: message || "بيانات القالب غير صالحة", details: parsed.error.flatten() }, { status: 422 });
    }
    const idemKey = readIdempotencyKey(parsed.data.idempotencyKey ?? request.headers.get("idempotency-key"));
    const audit = await requestContext();
    const actor: RecurringActor = {
      id: user.id,
      tenantId: user.tenantId,
      branchId: user.branchId,
      isPlatformAdmin: user.isPlatformAdmin,
    };
    const { value, replayed } = await prisma.$transaction((tx) =>
      withIdempotency(tx, user.tenantId, idemKey, "recurringTemplate.update", () =>
        updateRecurringTemplateTx(tx, user.tenantId, id, parsedRecurringTemplateInput(parsed.data), actor, audit),
      ),
    );
    return NextResponse.json({ ...value, replayed }, { status: 200 });
  } catch (error) {
    return apiError(error);
  }
}
