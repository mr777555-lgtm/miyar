import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { assertBranch, requireEmployee } from "@/lib/hr/access";
import { employeeUpdateSchema } from "@/lib/hr/schemas";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { logRequestEvent } from "@/lib/security/audit";

type Params = { params: Promise<{ id: string }> };

const nullable = (value: string | undefined | null) => (value ? value : null);

/** GET /api/hr/employees/:id */
export async function GET(_request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "hr.view" });
    const { id } = await params;
    const employee = await prisma.employee.findFirst({
      where: { id, tenantId: user.tenantId },
      include: { branch: { select: { id: true, nameAr: true, name: true } } },
    });
    if (!employee) return NextResponse.json({ error: "الموظف غير موجود" }, { status: 404 });
    return NextResponse.json({ employee });
  } catch (error) {
    return apiError(error);
  }
}

/** PATCH /api/hr/employees/:id — تعديل بيانات الموظف أو حالته */
export async function PATCH(request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "hr.manage" });
    const { id } = await params;
    await requireEmployee(user.tenantId, id);
    const parsed = employeeUpdateSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: "بيانات الموظف غير صالحة", details: parsed.error.flatten() }, { status: 422 });
    }
    const data = parsed.data;
    if (data.branchId !== undefined) await assertBranch(user.tenantId, data.branchId);
    const employee = await prisma.employee.update({
      where: { id, tenantId: user.tenantId },
      data: {
        ...(data.employeeNumber !== undefined ? { employeeNumber: data.employeeNumber } : {}),
        ...(data.nameAr !== undefined ? { nameAr: data.nameAr } : {}),
        ...(data.name !== undefined ? { name: nullable(data.name) } : {}),
        ...(data.nationalId !== undefined ? { nationalId: nullable(data.nationalId) } : {}),
        ...(data.jobTitle !== undefined ? { jobTitle: data.jobTitle } : {}),
        ...(data.department !== undefined ? { department: nullable(data.department) } : {}),
        ...(data.phone !== undefined ? { phone: nullable(data.phone) } : {}),
        ...(data.email !== undefined ? { email: nullable(data.email) } : {}),
        ...(data.hireDate !== undefined ? { hireDate: new Date(`${data.hireDate}T00:00:00.000Z`) } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.salaryCents !== undefined ? { salaryCents: data.salaryCents } : {}),
        ...(data.branchId !== undefined ? { branchId: data.branchId ?? null } : {}),
      },
    });
    await logRequestEvent({
      type: "HR_EMPLOYEE_UPDATED",
      severity: "info",
      detail: `تعديل الموظف ${id}`,
      source: "api",
      tenantId: user.tenantId,
    });
    return NextResponse.json({ employee });
  } catch (error) {
    return apiError(error);
  }
}

/** DELETE /api/hr/employees/:id — إيقاف فقط؛ لا حذف لبيانات المرتبطة بالحضور والمسير */
export async function DELETE(_request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "hr.manage" });
    const { id } = await params;
    await requireEmployee(user.tenantId, id);
    const employee = await prisma.employee.update({
      where: { id, tenantId: user.tenantId },
      data: { status: "INACTIVE" },
    });
    await logRequestEvent({
      type: "HR_EMPLOYEE_DEACTIVATED",
      severity: "warning",
      detail: `إيقاف الموظف ${id}`,
      source: "api",
      tenantId: user.tenantId,
    });
    return NextResponse.json({ ok: true, status: employee.status });
  } catch (error) {
    return apiError(error);
  }
}
