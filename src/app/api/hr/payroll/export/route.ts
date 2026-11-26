import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { payrollCsv, parseMonth } from "@/lib/hr/payroll";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { logRequestEvent } from "@/lib/security/audit";

/** POST /api/hr/payroll/export — تصدير CSV فقط؛ لا يُنشأ أي قيد محاسبي */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "hr.manage" });
    const body = await request.json().catch(() => ({}));
    const month = typeof body?.month === "string" ? body.month : "";
    if (!parseMonth(month)) return NextResponse.json({ error: "الشهر يجب أن يكون بصيغة YYYY-MM" }, { status: 422 });

    const run = await prisma.payrollRun.findUnique({
      where: { tenantId_month: { tenantId: user.tenantId, month } },
      include: {
        lines: {
          include: { employee: { select: { employeeNumber: true, nameAr: true } } },
          orderBy: { employee: { employeeNumber: "asc" } },
        },
      },
    });
    if (!run) throw new HttpError(409, "احسب مسير هذا الشهر أولاً", "HR_PAYROLL_NOT_CALCULATED");
    if (run.status !== "EXPORTED") {
      await prisma.payrollRun.update({
        where: { id: run.id },
        data: { status: "EXPORTED", exportedAt: new Date() },
      });
      await logRequestEvent({
        type: "HR_PAYROLL_EXPORTED",
        severity: "info",
        detail: `تصدير مسير ${month}`,
        source: "api",
        tenantId: user.tenantId,
      });
    }

    const csv = payrollCsv(month, run.lines.map((line) => ({
      employeeNumber: line.employee.employeeNumber,
      nameAr: line.employee.nameAr,
      presentDays: line.presentDays,
      leaveDays: line.leaveDays,
      baseCents: line.baseCents,
      allowancesCents: line.allowancesCents,
      deductionsCents: line.deductionsCents,
      netCents: line.netCents,
    })));
    return new NextResponse(csv, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="miyar-payroll-${month}.csv"`,
        "cache-control": "private, no-store",
      },
    });
  } catch (error) {
    return apiError(error);
  }
}
