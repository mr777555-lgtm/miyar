import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { resolveBranchReadScope } from "@/lib/branch-scope";
import { readIdempotencyKey, withIdempotency } from "@/lib/idempotency";
import { paginationMeta, parsePaging } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import {
  createRecurringTemplateTx,
  recurringTemplateInclude,
  type RecurringActor,
} from "@/lib/recurring-core";
import { serializeRecurringTemplate } from "@/lib/recurring";
import { requestContext } from "@/lib/security/audit";
import {
  createRecurringTemplateSchema,
  parsedRecurringTemplateInput,
} from "@/validators/recurring";

const statusSchema = z.enum(["DRAFT", "ACTIVE", "PAUSED", "COMPLETED", "CANCELLED"]);
const approvalSchema = z.enum(["PENDING", "APPROVED", "REJECTED"]);

/** GET /api/recurring-invoices — قوالب الفواتير المتكررة داخل نطاق الفرع */
export async function GET(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "invoices.view" });
    const params = new URL(request.url).searchParams;
    const paging = parsePaging(params, 100, 500);
    const branchId = await resolveBranchReadScope(user, params.get("branchId"));
    const status = statusSchema.safeParse(params.get("status"));
    const approval = approvalSchema.safeParse(params.get("approvalStatus"));
    const where = {
      tenantId: user.tenantId,
      ...(branchId ? { branchId } : {}),
      ...(status.success ? { status: status.data } : {}),
      ...(approval.success ? { approvalStatus: approval.data } : {}),
    };
    const [templates, total] = await Promise.all([
      prisma.recurringInvoiceTemplate.findMany({
        where,
        include: recurringTemplateInclude,
        orderBy: { nextIssueDate: "asc" },
        take: paging.take,
        skip: paging.skip,
      }),
      prisma.recurringInvoiceTemplate.count({ where }),
    ]);
    return NextResponse.json({
      templates: templates.map((template) => serializeRecurringTemplate(template)),
      pagination: paginationMeta(total, paging),
    });
  } catch (error) {
    return apiError(error);
  }
}

/** POST /api/recurring-invoices — قالب جديد بحالة DRAFT/PENDING حتى يُعتمد صراحةً */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "invoices.create" });
    const parsed = createRecurringTemplateSchema.safeParse(await request.json().catch(() => ({})));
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
      withIdempotency(tx, user.tenantId, idemKey, "recurringTemplate.create", () =>
        createRecurringTemplateTx(tx, parsedRecurringTemplateInput(parsed.data), actor, audit),
      ),
    );
    return NextResponse.json({ ...value, replayed }, { status: replayed ? 200 : 201 });
  } catch (error) {
    return apiError(error);
  }
}
