import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { requireEmployee } from "@/lib/hr/access";
import { leaveDays } from "@/lib/hr/payroll";
import { leaveSchema } from "@/lib/hr/schemas";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { logRequestEvent } from "@/lib/security/audit";

const toDay = (value: string) => new Date(`${value}T00:00:00.000Z`);

/** GET /api/hr/leaves — طلبات الإجازات */
export async function GET(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "hr.view" });
    const status = new URL(request.url).searchParams.get("status");
    const leaves = await prisma.leaveRequest.findMany({
      where: {
        tenantId: user.tenantId,
        ...(status && ["PENDING", "APPROVED", "REJECTED"].includes(status)
          ? { status: status as "PENDING" | "APPROVED" | "REJECTED" }
          : {}),
      },
      include: { employee: { select: { id: true, nameAr: true, employeeNumber: true } } },
      orderBy: { startDate: "desc" },
      take: 300,
    });
    return NextResponse.json({ leaves });
  } catch (error) {
    return apiError(error);
  }
}

/** POST /api/hr/leaves — يُحسب عدد الأيام في السيرفر، لا من الواجهة */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "hr.manage" });
    const parsed = leaveSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: "بيانات الإجازة غير صالحة", details: parsed.error.flatten() }, { status: 422 });
    }
    const data = parsed.data;
    const days = leaveDays(data.startDate, data.endDate);
    if (days < 1) return NextResponse.json({ error: "النطاق لا يحتوي أي يوم عمل" }, { status: 422 });
    await requireEmployee(user.tenantId, data.employeeId);
    const leave = await prisma.leaveRequest.create({
      data: {
        tenantId: user.tenantId,
        employeeId: data.employeeId,
        type: data.type,
        startDate: toDay(data.startDate),
        endDate: toDay(data.endDate),
        days,
        reason: data.reason || null,
      },
    });
    await logRequestEvent({
      type: "HR_LEAVE_REQUESTED",
      severity: "info",
      detail: `إجازة ${days} يوم للموظف ${data.employeeId}`,
      source: "api",
      tenantId: user.tenantId,
    });
    return NextResponse.json({ leave }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
