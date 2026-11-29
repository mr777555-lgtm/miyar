import type { Prisma } from "@prisma/client";
import { HttpError } from "./errors";
import { planReceipt } from "./purchasing";

export type PurchaseReceiptResult = {
  order: {
    id: string;
    number: string;
    tenantId: string;
    branchId: string;
    status: string;
    receivedAt: Date | null;
  };
  receivedLines: number;
  stockMovements: number;
  status: "PARTIALLY_RECEIVED" | "RECEIVED";
  received: Array<{ item: string; quantity: number }>;
};

/**
 * نواة الاستلام داخل معاملة واحدة: تخطيط الكميات، زيادة المخزون، سجلات الحركة،
 * وتحديث كميات السطور وحالة الأمر. لا توجد كتابة خارج المعاملة حتى يكتمل كل شيء.
 */
export async function receivePurchaseOrderTx(
  tx: Prisma.TransactionClient,
  orderId: string,
  quantities: Record<string, unknown> = {},
  note?: string | null,
): Promise<PurchaseReceiptResult> {
  const order = await tx.purchaseOrder.findUniqueOrThrow({
    where: { id: orderId },
    include: { lines: { orderBy: { lineNumber: "asc" } } },
  });
  if (!["APPROVED", "PARTIALLY_RECEIVED"].includes(order.status)) {
    throw new HttpError(409, "يجب اعتماد أمر الشراء قبل الاستلام");
  }

  const plan = planReceipt(
    order.lines.map((line) => ({
      id: line.id,
      productId: line.productId,
      itemName: line.itemName,
      quantity: Number(line.quantity),
      receivedQuantity: Number(line.receivedQuantity),
    })),
    quantities,
  );

  // تجميع الأصناف المكررة قبل الزيادة حتى لا يُنشأ أكثر من سطر حركة للصنف الواحد.
  const byProduct = new Map<string, { quantity: number; unitCost: number; name: string }>();
  for (const { line, quantity } of plan.planned) {
    if (!line.productId) continue; // صنف حر/خدمة بلا مخزون
    const previous = byProduct.get(line.productId);
    const lineCost = Number(order.lines.find((row) => row.id === line.id)?.unitPrice ?? 0);
    byProduct.set(line.productId, {
      quantity: (previous?.quantity ?? 0) + quantity,
      unitCost: previous?.unitCost ?? lineCost,
      name: previous?.name ?? line.itemName,
    });
  }

  for (const [productId, item] of byProduct) {
    await tx.stock.upsert({
      where: { branchId_productId: { branchId: order.branchId, productId } },
      update: { quantity: { increment: item.quantity } },
      create: {
        tenantId: order.tenantId,
        branchId: order.branchId,
        productId,
        quantity: item.quantity,
      },
    });
  }
  if (byProduct.size > 0) {
    await tx.stockMovement.createMany({
      data: [...byProduct].map(([productId, item]) => ({
        tenantId: order.tenantId,
        branchId: order.branchId,
        productId,
        type: "PURCHASE" as const,
        quantity: item.quantity,
        unitCost: item.unitCost,
        reference: order.number,
        note: note?.trim() || `استلام أمر الشراء ${order.number}`,
      })),
    });
  }

  for (const { line, quantity } of plan.planned) {
    await tx.purchaseOrderLine.update({
      where: { id: line.id },
      data: { receivedQuantity: { increment: quantity } },
    });
  }
  const updated = await tx.purchaseOrder.update({
    where: { id: orderId },
    data: { status: plan.status, receivedAt: plan.allReceived ? new Date() : order.receivedAt },
  });

  return {
    order: {
      id: updated.id,
      number: updated.number,
      tenantId: updated.tenantId,
      branchId: updated.branchId,
      status: String(updated.status),
      receivedAt: updated.receivedAt,
    },
    receivedLines: plan.planned.length,
    stockMovements: byProduct.size,
    status: plan.status,
    received: plan.planned.map(({ line, quantity }) => ({ item: line.itemName, quantity })),
  };
}
