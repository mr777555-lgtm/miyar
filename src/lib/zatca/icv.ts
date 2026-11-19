import { prisma } from "../prisma";

/**
 * يُرجع القيمة التالية للعداد التسلسلي (ICV) لفرع معين ويزيدها ذريًا.
 * القيد الفريد (branchId, icv) في جدول Invoice يمنع أي تكرار حتى مع التزامن.
 */
export async function nextICV(tenantId: string, branchId: string): Promise<number> {
  return prisma.$transaction(async (tx) => {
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
  });
}

/** آخر تجزئة في سلسلة فواتير الفرع (تُستخدم كـ previousHash) */
export async function lastInvoiceHash(tenantId: string, branchId: string): Promise<string> {
  const { FIRST_INVOICE_HASH } = await import("./hash");
  const last = await prisma.invoice.findFirst({
    where: { tenantId, branchId, invoiceHash: { not: null } },
    orderBy: [{ icv: "desc" }],
    select: { invoiceHash: true },
  });
  return last?.invoiceHash ?? FIRST_INVOICE_HASH;
}
