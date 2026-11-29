/** تحقق من كتابة الدفعة داخل معاملة حقيقية ثم التراجع الكامل بلا أثر متبقٍ. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { applyImportBatch, planImportChunk, planStockChanges, type BatchRow } from "../src/lib/import-batch";
import { buildImportIndex } from "../src/lib/import-index";

const prisma = new PrismaClient();

async function main() {
  const tenant = await prisma.tenant.findFirst({ select: { id: true } });
  const branch = tenant
    ? await prisma.branch.findFirst({ where: { tenantId: tenant.id }, select: { id: true } })
    : null;
  if (!tenant || !branch) throw new Error("BILLING_SEED_MISSING");

  const sku = `ROLLBACK-${randomUUID()}`;
  const name = "صنف تراجع تجريبي";
  const rows: BatchRow[] = [{
    name,
    nameAr: name,
    sku,
    barcode: `BC-${sku}`,
    salePrice: 10,
    purchasePrice: 4,
    vatRate: 0.15,
    unit: "PIECE",
    quantity: 7,
    reorderLevel: 0,
    category: "",
    description: "",
  }];
  const plan = planImportChunk(rows, buildImportIndex([], [], []));
  const stockPlan = planStockChanges(plan.products, new Map());
  const productId = plan.products[0]!.id;

  await assert.rejects(
    prisma.$transaction(async (tx) => {
      await applyImportBatch(tx, tenant.id, branch.id, plan, stockPlan);
      const created = await tx.product.findUnique({ where: { id: productId }, select: { name: true } });
      assert.equal(created?.name, name);
      const writtenStock = await tx.stock.findUnique({
        where: { branchId_productId: { branchId: branch.id, productId } },
        select: { quantity: true },
      });
      assert.equal(Number(writtenStock?.quantity), 7);
      const movements = await tx.stockMovement.count({ where: { productId } });
      assert.equal(movements, 1);
      throw new Error("ROLLBACK_PROBE");
    }),
    /ROLLBACK_PROBE/,
  );

  assert.equal(await prisma.product.count({ where: { id: productId } }), 0);
  assert.equal(await prisma.stock.count({ where: { branchId: branch.id, productId } }), 0);
  assert.equal(await prisma.stockMovement.count({ where: { productId } }), 0);

  // المسار الثاني المستخدم فعلياً في الإنتاج: صنف موجود يُحدَّث عبر UPDATE الخام ثم يُتراجع.
  const existing = await prisma.product.create({
    data: {
      tenantId: tenant.id,
      sku: `ROLLBACK-EXIST-${randomUUID()}`,
      barcode: `BC-EXIST-${randomUUID()}`,
      name: "قبل التحديث",
      nameAr: "قبل التحديث",
      salePrice: 1,
      purchasePrice: 1,
      vatRate: 0.15,
      unit: "PIECE",
    },
  });
  try {
    const updateRows: BatchRow[] = [{
      name: "بعد التحديث",
      nameAr: "بعد التحديث",
      sku: existing.sku ?? "",
      barcode: existing.barcode ?? "",
      salePrice: 5,
      purchasePrice: 2,
      vatRate: 0.15,
      unit: "PIECE",
      quantity: 3,
      reorderLevel: 0,
      category: "",
      description: "",
    }];
    const index = buildImportIndex([existing], [], []);
    const updatePlan = planImportChunk(updateRows, index);
    const updateStock = planStockChanges(updatePlan.products, new Map());
    assert.equal(updatePlan.updates.length, 1);
    assert.equal(updatePlan.newProducts.length, 0);

    await assert.rejects(
      prisma.$transaction(async (tx) => {
        await applyImportBatch(tx, tenant.id, branch.id, updatePlan, updateStock, true);
        const updated = await tx.product.findUnique({ where: { id: existing.id }, select: { name: true } });
        assert.equal(updated?.name, "بعد التحديث");
        const written = await tx.stock.findUnique({
          where: { branchId_productId: { branchId: branch.id, productId: existing.id } },
          select: { quantity: true },
        });
        assert.equal(Number(written?.quantity), 3);
        throw new Error("ROLLBACK_PROBE_UPDATE");
      }),
      /ROLLBACK_PROBE_UPDATE/,
    );

    const after = await prisma.product.findUnique({ where: { id: existing.id }, select: { name: true } });
    assert.equal(after?.name, "قبل التحديث");
    assert.equal(await prisma.stock.count({ where: { branchId: branch.id, productId: existing.id } }), 0);
    assert.equal(await prisma.stockMovement.count({ where: { productId: existing.id } }), 0);
  } finally {
    await prisma.product.delete({ where: { id: existing.id } });
  }
  console.log("✅ استيراد دفعي: كتابة مجمّعة وتراجع كامل للمسارين جديد/تحديث بلا أثر");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
