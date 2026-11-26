import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { calculatePayroll, leaveDays, parseDay, parseMonth, workdays } from "@/lib/hr/payroll";
import { payrollRunSchema } from "@/lib/hr/schemas";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { logRequestEvent, logTxEvent, requestContext } from "@/lib/security/audit";

/** GET /api/hr/payroll — المسيرات المحفوظة للشركة */
export async function GET() {
  try {
    const user = await requireAuth(undefined, { capability: "hr.view" });
    const runs = await prisma.payrollRun.findMany({
      where: { tenantId: user.tenantId },
      include: { _count: { select: { lines: true } } },
      orderBy: { month: "desc" },
      take: 60,
    });
    return NextResponse.json({ runs });
  } catch (error) {
    return apiError(error);
  }
}

/** POST /api/hr/payroll — حساب مسير الشهر من الحضور والإجازات المعتمدة (بلا قيد محاسبي) */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "hr.manage" });
    const parsed = payrollRunSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: "بيانات المسير غير صالحة", details: parsed.error.flatten() }, { status: 422 });
    }
    const { month } = parsed.data;
    const adjustments = (parsed.data.adjustments ?? {}) as Record<string, {
      allowancesCents?: number; deductionsCents?: number; note?: string;
    }>;
    const range = parseMonth(month)!;
    const existing = await prisma.payrollRun.findUnique({
      where: { tenantId_month: { tenantId: user.tenantId, month } },
      select: { status: true },
    });
    if (existing?.status === "EXPORTED") {
      throw new HttpError(409, "هذا المسير صُدِّر بالفعل — لا يُعاد حسابه", "HR_PAYROLL_EXPORTED");
    }

    const totalWorkdays = workdays(range.start, range.endExclusive);
    const [employees, grouped, approved] = await Promise.all([
      prisma.employee.findMany({
        where: { tenantId: user.tenantId, status: "ACTIVE" },
        orderBy: { employeeNumber: "asc" },
        select: { id: true, employeeNumber: true, nameAr: true, salaryCents: true },
      }),
      prisma.attendanceRecord.groupBy({
        by: ["employeeId", "status"],
        where: { tenantId: user.tenantId, date: { gte: range.start, lt: range.endExclusive } },
        _count: { _all: true },
      }),
      prisma.leaveRequest.findMany({
        where: {
          tenantId: user.tenantId,
          status: "APPROVED",
          startDate: { lt: range.endExclusive },
          endDate: { gte: range.start },
        },
        select: { employeeId: true, startDate: true, endDate: true },
      }),
    ]);

    const counts = new Map<string, { present: number; absent: number; leave: number }>();
    for (const row of grouped) {
      const entry = counts.get(row.employeeId) ?? { present: 0, absent: 0, leave: 0 };
      if (row.status === "PRESENT" || row.status === "LATE") entry.present += row._count._all;
      if (row.status === "ABSENT") entry.absent += row._count._all;
      if (row.status === "LEAVE") entry.leave += row._count._all;
      counts.set(row.employeeId, entry);
    }
    const leaveByEmployee = new Map<string, number>();
    for (const item of approved) {
      const startISO = item.startDate.toISOString().slice(0, 10);
      const endISO = item.endDate.toISOString().slice(0, 10);
      const clippedStart = startISO < month + "-01" ? month + "-01" : startISO;
      const lastDay = new Date(range.endExclusive.getTime() - 86_400_000).toISOString().slice(0, 10);
      const clippedEnd = endISO > lastDay ? lastDay : endISO;
      const days = leaveDays(clippedStart, clippedEnd);
      leaveByEmployee.set(item.employeeId, (leaveByEmployee.get(item.employeeId) ?? 0) + days);
    }

    const lines = employees.map((employee) => {
      const attendance = counts.get(employee.id) ?? { present: 0, absent: 0, leave: 0 };
      const approvedDays = leaveByEmployee.get(employee.id) ?? 0;
      const adjustment = adjustments[employee.id] ?? {};
      const result = calculatePayroll({
        salaryCents: employee.salaryCents,
        presentDays: attendance.present,
        leaveDays: attendance.leave + approvedDays,
        workdays: totalWorkdays,
        allowancesCents: adjustment.allowancesCents ?? 0,
        deductionsCents: adjustment.deductionsCents ?? 0,
      });
      return {
        tenantId: user.tenantId,
        employeeId: employee.id,
        baseCents: result.baseCents,
        allowancesCents: result.allowancesCents,
        deductionsCents: result.deductionsCents,
        netCents: result.netCents,
        presentDays: attendance.present,
        absentDays: attendance.absent,
        leaveDays: attendance.leave + approvedDays,
        note: adjustment.note ?? null,
      };
    });

    const audit = await requestContext();
    const run = await prisma.$transaction(async (tx) => {
      const saved = await tx.payrollRun.upsert({
        where: { tenantId_month: { tenantId: user.tenantId, month } },
        create: { tenantId: user.tenantId, month, createdById: user.id },
        update: { status: "DRAFT", exportedAt: null, createdById: user.id },
      });
      await tx.payrollLine.deleteMany({ where: { runId: saved.id, tenantId: user.tenantId } });
      if (lines.length) await tx.payrollLine.createMany({ data: lines.map((line) => ({ ...line, runId: saved.id })) });
      await logTxEvent(tx, {
        ...audit,
        type: "HR_PAYROLL_CALCULATED",
        severity: "info",
        detail: `مسير ${month} — ${lines.length} موظف`,
        source: "api",
        tenantId: user.tenantId,
      });
      return saved;
    });
    const savedLines = await prisma.payrollLine.findMany({
      where: { runId: run.id },
      include: { employee: { select: { employeeNumber: true, nameAr: true } } },
      orderBy: { employee: { employeeNumber: "asc" } },
    });
    await logRequestEvent({
      type: "HR_PAYROLL_READY",
      severity: "info",
      detail: `مسير ${month} جاهز للتصدير`,
      source: "api",
      tenantId: user.tenantId,
    });
    return NextResponse.json({ run, lines: savedLines, workdays: totalWorkdays }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
