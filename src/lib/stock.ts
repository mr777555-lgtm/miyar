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
  // تجميع الكميات قبل المقارنة: تكرار الصنف في أكثر من سطر لا يجب أن يتجاوز الرصيد.
  const requested = new Map<string, number>();
  for (const item of items) {
    if (!item.productId || item.quantity <= 0) continue;
    requested.set(item.productId, (requested.get(item.productId) ?? 0) + item.quantity);
  }

  const byProduct = new Map(rows.map((row) => [row.productId, row]));
  for (const [productId, quantity] of requested) {
    const row = byProduct.get(productId);
    if (!row) continue;
    const available = Math.max(
      0,
      Number(row.quantity) - (respectReservation ? Number(row.reserved) : 0),
    );
    if (available + 0.000001 < quantity) {
      return { productId, available, requested: quantity };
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
  const ids = [...new Set(
    items.filter((item) => item.productId && item.quantity > 0).map((item) => item.productId as string),
  )];
  if (!ids.length) return;
  // استعلام واحد وخريطة، ثم تحديث مشروط ذري لكل منتج مختلف مرة واحدة.
  // UPDATE ... WHERE يمنع فقدان تحديث متزامن، ويمنع الحجز فوق الرصيد أو تحريراً سالباً.
  const rows = await tx.stock.findMany({
    where: { tenantId, branchId, productId: { in: ids } },
    select: { id: true, productId: true },
  });
  const byProduct = new Map(rows.map((row) => [row.productId, row.id]));
  const deltas = new Map<string, number>();
  for (const item of items) {
    if (!item.productId || item.quantity <= 0) continue;
    deltas.set(item.productId, (deltas.get(item.productId) ?? 0) + direction * item.quantity);
  }
  for (const [productId, delta] of deltas) {
    const stockId = byProduct.get(productId);
    if (!stockId) throw new HttpError(409, "INSUFFICIENT_STOCK");
    const affected = await tx.$executeRaw`
      UPDATE "Stock"
      SET "reserved" = "reserved" + ${delta}::numeric, "updatedAt" = NOW()
      WHERE "id" = ${stockId}::uuid
        AND "tenantId" = ${tenantId}::uuid
        AND "branchId" = ${branchId}::uuid
        AND "reserved" + ${delta}::numeric >= 0
        AND "reserved" + ${delta}::numeric <= "quantity"
    `;
    if (affected !== 1) throw new HttpError(409, direction === 1 ? "INSUFFICIENT_STOCK" : "INVALID_RELEASE");
  }
}
