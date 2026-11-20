import type { Prisma } from "@prisma/client";
import { FIRST_INVOICE_HASH } from "./hash";

/**
 * يُرجع القيمة التالية للعداد التسلسلي (ICV) داخل المعاملة الحالية.
 * إجراء الزيادة وحجز الرقم وتجزئة السلسلة يجب أن يكونوا في معاملة واحدة.
 */
export async function nextICV(
  tx: Prisma.TransactionClient,
  tenantId: string,
  branchId: string,
): Promise<number> {
  await tx.iCVCounter.upsert({
    where: { tenantId_branchId: { tenantId, branchId } },
    update: {},
    create: { tenantId, branchId, lastValue: 0 },
  });

  const counter = await tx.iCVCounter.update({
    where: { tenantId_branchId: { tenantId, branchId } },
    data: { lastValue: { increment: 1 } },
    select: { lastValue: true },
  });

  return counter.lastValue;
}

/** آخر تجزئة في سلسلة فواتير الفرع (تُستخدم كـ previousHash) */
export async function lastInvoiceHash(
  tx: Prisma.TransactionClient,
  tenantId: string,
  branchId: string,
): Promise<string> {
  const last = await tx.invoice.findFirst({
    where: { tenantId, branchId, invoiceHash: { not: null } },
    orderBy: [{ icv: "desc" }],
    select: { invoiceHash: true },
  });
  return last?.invoiceHash ?? FIRST_INVOICE_HASH;
}
