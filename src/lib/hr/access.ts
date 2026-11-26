import { HttpError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

/** كل سجلات الموارد البشرية مقيدة بالشركة النشطة — لا ثقة في معرّف قادم من الواجهة. */
export async function requireEmployee(tenantId: string, employeeId: string) {
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, tenantId },
    select: { id: true, tenantId: true, salaryCents: true, status: true },
  });
  if (!employee) throw new HttpError(404, "الموظف غير موجود", "HR_EMPLOYEE_NOT_FOUND");
  return employee;
}

export async function assertBranch(tenantId: string, branchId: string | null | undefined) {
  if (!branchId) return;
  const branch = await prisma.branch.findFirst({
    where: { id: branchId, tenantId },
    select: { id: true },
  });
  if (!branch) throw new HttpError(422, "الفرع لا يتبع الشركة الحالية", "HR_BRANCH_INVALID");
}
