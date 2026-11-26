import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { assertBranch } from "@/lib/hr/access";
import { employeeSchema } from "@/lib/hr/schemas";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { logTxEvent, requestContext } from "@/lib/security/audit";

const nullable = (value: string | undefined | null) => (value ? value : null);
const toDay = (value: string) => new Date(`${value}T00:00:00.000Z`);

/** GET /api/hr/employees — سجل الموظفين في الشركة النشطة */
export async function GET(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "hr.view" });
    const status = new URL(request.url).searchParams.get("status");
    const employees = await prisma.employee.findMany({
      where: {
        tenantId: user.tenantId,
        ...(status && ["ACTIVE", "INACTIVE", "TERMINATED"].includes(status) ? { status: status as "ACTIVE" | "INACTIVE" | "TERMINATED" } : {}),
      },
      include: { branch: { select: { id: true, nameAr: true, name: true, code: true } } },
      orderBy: { employeeNumber: "asc" },
      take: 300,
    });
    return NextResponse.json({ employees });
  } catch (error) {
    return apiError(error);
  }
}

/** POST /api/hr/employees — إضافة موظف */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "hr.manage" });
    const parsed = employeeSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: "بيانات الموظف غير صالحة", details: parsed.error.flatten() }, { status: 422 });
    }
    const data = parsed.data;
    await assertBranch(user.tenantId, data.branchId);
    const audit = await requestContext();
    const employee = await prisma.$transaction(async (tx) => {
      const created = await tx.employee.create({
        data: {
          tenantId: user.tenantId,
          branchId: data.branchId ?? null,
          employeeNumber: data.employeeNumber,
          nameAr: data.nameAr,
          name: nullable(data.name),
          nationalId: nullable(data.nationalId),
          jobTitle: data.jobTitle,
          department: nullable(data.department),
          phone: nullable(data.phone),
          email: nullable(data.email),
          hireDate: toDay(data.hireDate),
          status: data.status ?? "ACTIVE",
          salaryCents: data.salaryCents,
        },
      });
      await logTxEvent(tx, {
        ...audit,
        type: "HR_EMPLOYEE_CREATED",
        severity: "info",
        detail: `إضافة موظف برقم ${created.employeeNumber}`,
        source: "api",
        tenantId: user.tenantId,
      });
      return created;
    });
    return NextResponse.json({ employee }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
