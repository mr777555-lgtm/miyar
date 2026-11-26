import type { Prisma } from "@prisma/client";
import { HttpError } from "./errors";

export type SaleStockItem = { productId: string | null; quantity: number };
export type StockAvailability = { id: string; productId: string; quantity: unknown; reserved: unknown };
export type StockShortage = { productId: string; available: number; requested: number };

/**
 * available = quantity - reserved عند البيع المباشر؛ أو quantity عند فوترة أمر محجوز،
 * لأن الكمية المحجوزة تُستهلك في نفس المعاملة ويُخفَّض `reserved` بعدها.
 * الصنف الذي لا يملك سجل مخزون يُعدّ غير متتبَّع مخزنياً (مثل الخدمة) ولا يمنع البيع،
 * لكن لا تُنشأ له حركة مخزون وهمية.
 */
export function findStockShortage(
  items: SaleStockItem[],
  rows: StockAvailability[],
  respectReservation: boolean,
): StockShortage | null {
  for (const item of items) {
    if (!item.productId || item.quantity <= 0) continue;
    const row = rows.find((r) => r.productId === item.productId);
    if (!row) continue;
    const available = Math.max(
      0,
      Number(row.quantity) - (respectReservation ? Number(row.reserved) : 0),
    );
    if (available + 0.000001 < item.quantity) {
      return { productId: item.productId, available, requested: item.quantity };
    }
  }
  return null;
}

/** يُستدعى داخل معاملة الإصدار: يمنع الرصيد السالب قبل أي خصم أو حركة مخزون. */
export async function loadStockForSale(
  tx: Prisma.TransactionClient,
  tenantId: string,
  branchId: string,
  items: SaleStockItem[],
  respectReservation: boolean,
): Promise<StockAvailability[]> {
  const ids = [...new Set(items.map((i) => i.productId).filter((v): v is string => Boolean(v)))];
  if (!ids.length) return [];
  const rows = await tx.stock.findMany({
    where: { tenantId, branchId, productId: { in: ids } },
    select: { id: true, productId: true, quantity: true, reserved: true },
  });
  const shortage = findStockShortage(items, rows, respectReservation);
  if (shortage) {
    throw new HttpError(
      422,
      `الرصيد المتوفر غير كافٍ (المتوفر ${shortage.available}، المطلوب ${shortage.requested})`,
      "INSUFFICIENT_STOCK",
    );
  }
  return rows;
}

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
