import { prisma } from "./prisma";

export type OwnedModel =
  | "branch"
  | "customer"
  | "supplier"
  | "supplierInvoice"
  | "product"
  | "category"
  | "account"
  | "quotation"
  | "user";

/**
 * يتحقق أن كل معرّف أرسله العميل يعود فعليًا إلى مؤسسة المستخدم.
 * Prisma يتحقق من وجود المفتاح الأجنبي فقط، لا من ملكيته — لذلك نفحص tenantId صراحةً.
 */
export async function assertOwned(
  tenantId: string,
  refs: Partial<Record<OwnedModel, (string | null | undefined)[]>>,
): Promise<void> {
  const counters: Record<OwnedModel, (ids: string[]) => Promise<number>> = {
    branch: (ids) => prisma.branch.count({ where: { tenantId, id: { in: ids } } }),
    customer: (ids) => prisma.customer.count({ where: { tenantId, id: { in: ids } } }),
    supplier: (ids) => prisma.supplier.count({ where: { tenantId, id: { in: ids } } }),
    supplierInvoice: (ids) => prisma.supplierInvoice.count({ where: { tenantId, id: { in: ids } } }),
    product: (ids) => prisma.product.count({ where: { tenantId, id: { in: ids } } }),
    category: (ids) => prisma.category.count({ where: { tenantId, id: { in: ids } } }),
    account: (ids) => prisma.account.count({ where: { tenantId, id: { in: ids } } }),
    quotation: (ids) => prisma.quotation.count({ where: { tenantId, id: { in: ids } } }),
    user: (ids) => prisma.user.count({ where: { tenantId, id: { in: ids } } }),
  };

  for (const [model, values] of Object.entries(refs)) {
    const ids = [...new Set((values ?? []).filter((v): v is string => Boolean(v)))];
    if (ids.length === 0) continue;
    const count = await counters[model as OwnedModel](ids);
    if (count !== ids.length) throw new Error("INVALID_REFERENCE");
  }
}
