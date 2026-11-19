import type { Prisma } from "@prisma/client";

/** حجز/إطلاق كمية من المخزون دون خصمها فعليًا حتى تُصدر الفاتورة */
export async function adjustReserved(
  tx: Prisma.TransactionClient,
  tenantId: string,
  branchId: string,
  items: Array<{ productId: string | null; quantity: number }>,
  direction: 1 | -1,
) {
  for (const item of items) {
    if (!item.productId || item.quantity <= 0) continue;
    const stock = await tx.stock.findFirst({
      where: { tenantId, branchId, productId: item.productId },
      select: { id: true, reserved: true },
    });
    if (!stock) continue;
    const next = Math.max(0, Number(stock.reserved) + direction * item.quantity);
    await tx.stock.update({ where: { id: stock.id }, data: { reserved: next } });
  }
}
