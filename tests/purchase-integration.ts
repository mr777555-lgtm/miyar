import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { HttpError } from "../src/lib/errors";
import { receivePurchaseOrderTx } from "../src/lib/purchase-receipt";

const prisma = new PrismaClient();

async function main() {
  const tenant = await prisma.tenant.findFirstOrThrow({ where: { vatNumber: "300000000000003" } });
  const branch = await prisma.branch.findFirstOrThrow({ where: { tenantId: tenant.id, code: "MAIN" } });
  const product = await prisma.product.findFirstOrThrow({ where: { tenantId: tenant.id, sku: "SUB-4-2HP" } });
  const before = await prisma.stock.findFirstOrThrow({ where: { branchId: branch.id, productId: product.id } });
  const movementsBefore = await prisma.stockMovement.count({
    where: { tenantId: tenant.id, branchId: branch.id, productId: product.id, type: "PURCHASE" },
  });

  const stamp = Date.now().toString(36);
  const supplier = await prisma.supplier.create({
    data: { tenantId: tenant.id, name: `مورد اختبار ${stamp}`, nameAr: `مورد اختبار ${stamp}` },
  });
  const order = await prisma.purchaseOrder.create({
    data: {
      tenantId: tenant.id,
      branchId: branch.id,
      supplierId: supplier.id,
      number: `PO-TEST-${stamp}`,
      orderDate: new Date(),
      status: "APPROVED",
      subtotal: 100,
      vatAmount: 15,
      total: 115,
      lines: {
        create: [
          {
            lineNumber: 1, itemName: product.nameAr ?? product.name, productId: product.id,
            quantity: 4, unitPrice: 10, taxRate: 0.15, taxAmount: 6, lineTotal: 46,
          },
          {
            lineNumber: 2, itemName: "خدمة بدون مخزون", productId: null,
            quantity: 2, unitPrice: 20, taxRate: 0.15, taxAmount: 6, lineTotal: 46,
          },
        ],
      },
    },
    include: { lines: { orderBy: { lineNumber: "asc" } } },
  });
  const [stockLine, freeLine] = order.lines;

  const partial = await prisma.$transaction((tx) =>
    receivePurchaseOrderTx(tx, order.id, { [stockLine.id]: 1.5, [freeLine.id]: 1 }),
  );
  assert.equal(partial.status, "PARTIALLY_RECEIVED");
  assert.equal(partial.receivedLines, 2);
  assert.equal(partial.stockMovements, 1, "الصنف الحر لا يُنشأ حركة مخزون");

  let after = await prisma.stock.findFirstOrThrow({ where: { branchId: branch.id, productId: product.id } });
  assert.equal(Number(after.quantity), Number(before.quantity) + 1.5);
  const movement = await prisma.stockMovement.findFirstOrThrow({
    where: { tenantId: tenant.id, productId: product.id, reference: order.number },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(Number(movement.quantity), 1.5);
  assert.equal(movement.type, "PURCHASE");
  assert.equal(movement.reference, order.number);

  const complete = await prisma.$transaction((tx) =>
    receivePurchaseOrderTx(tx, order.id, { [stockLine.id]: 2.5, [freeLine.id]: 1 }),
  );
  assert.equal(complete.status, "RECEIVED");
  after = await prisma.stock.findFirstOrThrow({ where: { branchId: branch.id, productId: product.id } });
  assert.equal(Number(after.quantity), Number(before.quantity) + 4);

  const movementsAfter = await prisma.stockMovement.count({
    where: { tenantId: tenant.id, branchId: branch.id, productId: product.id, type: "PURCHASE" },
  });
  assert.equal(movementsAfter - movementsBefore, 2, "استلامان جزئيان = حركتان، لا حركة لكل سطر");

  const lines = await prisma.purchaseOrderLine.findMany({ where: { purchaseOrderId: order.id } });
  assert.equal(Number(lines.find((row) => row.id === stockLine.id)?.receivedQuantity), 4);
  assert.equal(Number(lines.find((row) => row.id === freeLine.id)?.receivedQuantity), 2);
  const finalized = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: order.id } });
  assert.equal(finalized.status, "RECEIVED");
  assert.ok(finalized.receivedAt);

  await assert.rejects(
    prisma.$transaction((tx) => receivePurchaseOrderTx(tx, order.id, { [stockLine.id]: 1 })),
    (error: unknown) => error instanceof HttpError && error.status === 409,
  );
  const unchanged = await prisma.stock.findFirstOrThrow({ where: { branchId: branch.id, productId: product.id } });
  assert.equal(Number(unchanged.quantity), Number(before.quantity) + 4, "الاستلام المرفوض لا يغيّر المخزون");

  console.log(`✅ مشتريات: مورد ← أمر ${order.number} ← استلام جزئي/كامل ← مخزون ${Number(before.quantity)} → ${Number(unchanged.quantity)}`);
}

main()
  .catch((error) => { console.error(error); process.exit(1); })
  .finally(() => prisma.$disconnect());
