import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { resolveBranchReadScope } from "@/lib/branch-scope";
import { paginationMeta, parsePaging } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { serializeRecurringRun } from "@/lib/recurring";
import { recurringRunInclude } from "@/lib/recurring-core";

const statusSchema = z.enum(["PENDING_APPROVAL", "GENERATED", "REJECTED", "FAILED"]);

/** GET /api/recurring-invoices/runs — طلبات الإصدار المعلّقة وسجلها داخل نطاق الفرع */
export async function GET(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "invoices.view" });
    const params = new URL(request.url).searchParams;
    const paging = parsePaging(params, 100, 500);
    const branchId = await resolveBranchReadScope(user, params.get("branchId"));
    const status = statusSchema.safeParse(params.get("status"));
    const where = {
      tenantId: user.tenantId,
      ...(branchId ? { template: { branchId } } : {}),
      ...(status.success ? { status: status.data } : {}),
    };
    const [runs, total] = await Promise.all([
      prisma.recurringInvoiceRun.findMany({
        where,
        include: recurringRunInclude,
        orderBy: { createdAt: "desc" },
        take: paging.take,
        skip: paging.skip,
      }),
      prisma.recurringInvoiceRun.count({ where }),
    ]);
    return NextResponse.json({
      runs: runs.map(serializeRecurringRun),
      pagination: paginationMeta(total, paging),
    });
  } catch (error) {
    return apiError(error);
  }
}
