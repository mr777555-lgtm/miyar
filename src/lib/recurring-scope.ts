import { resolveBranchReadScope } from "./branch-scope";
import { HttpError } from "./errors";
import { prisma } from "./prisma";
import type { SessionUser } from "./rbac";

/** القراءة/التعديل على قالب داخل نطاق الفرع نفسه: لا توسّع branches.viewAll قيود الفرع. */
export async function findScopedRecurringTemplate(user: SessionUser, id: string) {
  const branchId = await resolveBranchReadScope(user);
  const template = await prisma.recurringInvoiceTemplate.findFirst({
    where: { id, tenantId: user.tenantId, ...(branchId ? { branchId } : {}) },
    select: { id: true, branchId: true },
  });
  if (!template) throw new HttpError(404, "RECURRING_TEMPLATE_NOT_FOUND", "RECURRING_TEMPLATE_NOT_FOUND");
  return template;
}

/** نطاق طلب الإصدار يتبع القالب، لا فرع المستخدم وحده. */
export async function findScopedRecurringRun(user: SessionUser, id: string) {
  const branchId = await resolveBranchReadScope(user);
  const run = await prisma.recurringInvoiceRun.findFirst({
    where: {
      id,
      tenantId: user.tenantId,
      ...(branchId ? { template: { branchId } } : {}),
    },
    select: { id: true, templateId: true },
  });
  if (!run) throw new HttpError(404, "RECURRING_RUN_NOT_FOUND", "RECURRING_RUN_NOT_FOUND");
  return run;
}
