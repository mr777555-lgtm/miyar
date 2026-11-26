import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { requireEmployee } from "@/lib/hr/access";
import { parseMonth } from "@/lib/hr/payroll";
import { attendanceSchema } from "@/lib/hr/schemas";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { logRequestEvent } from "@/lib/security/audit";

const toDay = (value: string) => new Date(`${value}T00:00:00.000Z`);

/** GET /api/hr/attendance?month=YYYY-MM — سجل حضور شهر واحد */
export async function GET(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "hr.view" });
    const month = parseMonth(new URL(request.url).searchParams.get("month"));
    if (!month) return NextResponse.json({ error: "الشهر يجب أن يكون بصيغة YYYY-MM" }, { status: 422 });
    const records = await prisma.attendanceRecord.findMany({
      where: { tenantId: user.tenantId, date: { gte: month.start, lt: month.endExclusive } },
      include: { employee: { select: { id: true, nameAr: true, employeeNumber: true } } },
      orderBy: [{ date: "desc" }, { employee: { employeeNumber: "asc" } }],
      take: 2000,
    });
    return NextResponse.json({ records, month });
  } catch (error) {
    return apiError(error);
  }
}

/** POST /api/hr/attendance — تسجيل أو تعديل يوم لموظف (مفتاح فريد لكل يوم) */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "hr.manage" });
    const parsed = attendanceSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: "بيانات الحضور غير صالحة", details: parsed.error.flatten() }, { status: 422 });
    }
    const data = parsed.data;
    await requireEmployee(user.tenantId, data.employeeId);
    const record = await prisma.attendanceRecord.upsert({
      where: {
        tenantId_employeeId_date: {
          tenantId: user.tenantId,
          employeeId: data.employeeId,
          date: toDay(data.date),
        },
      },
      create: {
        tenantId: user.tenantId,
        employeeId: data.employeeId,
        date: toDay(data.date),
        status: data.status,
        minutes: data.minutes,
        notes: data.notes || null,
      },
      update: {
        status: data.status,
        minutes: data.minutes,
        notes: data.notes || null,
      },
    });
    await logRequestEvent({
      type: "HR_ATTENDANCE_SAVED",
      severity: "info",
      detail: `حضور ${data.date} للموظف ${data.employeeId}`,
      source: "api",
      tenantId: user.tenantId,
    });
    return NextResponse.json({ record }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
