/** استيراد الأصناف على دفعات: تخطيط خالص ثم كتابة مُجمَّعة باستعلامات قليلة. */
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import {
  buildImportIndex,
  indexedProductId,
  registerProduct,
  type ImportIndex,
} from "./import-index";

export type BatchUnit = "PIECE" | "BOX" | "KG" | "LITER" | "METER" | "SERVICE" | "OTHER";

export type BatchRow = {
  name: string;
  nameAr: string;
  sku: string;
  barcode: string;
  salePrice: number;
  purchasePrice?: number | null;
  vatRate: number;
  unit: BatchUnit;
  quantity: number;
  reorderLevel: number;
  category: string;
  description: string;
};

export type ProductPatch = {
  name: string;
  nameAr: string | null;
  categoryId: string | null;
  salePrice: number;
  purchasePrice: number;
  vatRate: number;
  unit: BatchUnit;
  reorderLevel: number;
  description: string | null;
};

export type PlannedProduct = {
  rowIndex: number;
  id: string;
  isNew: boolean;
  sku: string;
  barcode: string;
  quantity: number;
  patch: ProductPatch;
};

export type PlannedImport = {
  products: PlannedProduct[];
  newProducts: PlannedProduct[];
  updates: PlannedProduct[];
};

export type PlannedStock = {
  id: string;
  productId: string;
  quantity: number;
};

export type PlannedMovement = {
  productId: string;
  quantity: number;
  type: "OPENING" | "ADJUSTMENT";
  unitCost: number | null;
  rowIndex: number;
};

export type PlannedStockChanges = {
  stocks: PlannedStock[];
  movements: PlannedMovement[];
};

/**
 * يوزّع معرّفات المنتجات قبل الكتابة، بحيث يمكن إنشاء كل PRODUCTS الدفعة بـ createMany،
 * ثم ربط المخزون والحركات بها بلا استعلام لكل صف.
 */
export function planImportChunk(rows: BatchRow[], index: ImportIndex): PlannedImport {
  const products: PlannedProduct[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    let id = indexedProductId(index, row.sku, row.barcode);
    const isNew = !id;
    if (!id) {
      id = randomUUID();
      // التسجيل قبل الصفوف التالية يمنع تكرار نفسه الصنف داخل الدفعة.
      registerProduct(index, { id, sku: row.sku || null, barcode: row.barcode || null });
    }
    const code = row.category ? row.category.slice(0, 60) : "";
    products.push({
      rowIndex: i,
      id,
      isNew,
      sku: row.sku,
      barcode: row.barcode,
      quantity: row.quantity,
      patch: {
        name: row.name,
        nameAr: row.nameAr || null,
        categoryId: code ? index.categories.get(code) ?? null : null,
        salePrice: row.salePrice,
        purchasePrice: row.purchasePrice ?? 0,
        vatRate: row.vatRate,
        unit: row.unit,
        reorderLevel: row.reorderLevel,
        description: row.description || null,
      },
    });
  }

  return {
    products,
    newProducts: products.filter((product) => product.isNew),
    updates: products.filter((product) => !product.isNew),
  };
}

/**
 * يحسب الرصيد النهائي لكل منتج وحركاته مرة واحدة، مع الحفاظ على دلالة الصفوف المتكررة:
 * أول ظهور بلا رصيد سابق = OPENING، وما بعده = ADJUSTMENT.
 */
export function planStockChanges(
  products: PlannedProduct[],
  initialStocks: Map<string, number>,
): PlannedStockChanges {
  const current = new Map(initialStocks);
  const movements: PlannedMovement[] = [];

  for (const product of products) {
    const prior = current.get(product.id);
    const delta = product.quantity - (prior ?? 0);
    if (delta !== 0) {
      movements.push({
        productId: product.id,
        quantity: delta,
        type: prior === undefined ? "OPENING" : "ADJUSTMENT",
        unitCost: product.patch.purchasePrice ?? null,
        rowIndex: product.rowIndex,
      });
    }
    current.set(product.id, product.quantity);
  }

  const stocks = [...current].map(([productId, quantity]) => ({
    id: randomUUID(),
    productId,
    quantity,
  }));

  return { stocks, movements };
}

/** إعادة ربط المعرّفات المؤقتة بالصفوف الموجودة فعلاً حين تسبق عملية موازية إنشاء منتج بنفس الرمز. */
export function remapRacedProducts(
  plan: PlannedImport,
  index: ImportIndex,
  resolvedRows: Array<{ id: string; sku: string | null; barcode: string | null }>,
): void {
  const resolved = buildImportIndex(resolvedRows, [], []);
  const remap = new Map<string, string>();
  for (const product of plan.newProducts) {
    const actual = indexedProductId(resolved, product.sku, product.barcode);
    if (actual && actual !== product.id) remap.set(product.id, actual);
    const finalId = actual ?? product.id;
    registerProduct(index, { id: finalId, sku: product.sku || null, barcode: product.barcode || null });
  }
  if (!remap.size) return;
  for (const product of [...plan.products, ...plan.newProducts, ...plan.updates]) {
    product.id = remap.get(product.id) ?? product.id;
  }
}

type BatchClient = Prisma.TransactionClient;

/** كتابة الدفعة كاملة: 1 CREATEMany + 1 UPDATE<void> + 1 UPSERT<void> + 1 CREATEMany للحركات. */
export async function applyImportBatch(
  tx: BatchClient,
  tenantId: string,
  branchId: string,
  plan: PlannedImport,
  stock: PlannedStockChanges,
  productsAlreadyCreated = false,
): Promise<void> {
  // المسار الذي يحتاج إعادة ربط المعرّفات بعد سباق الإنشاء يكتب المنتجات بنفسه؛
  // بقية المسارات تمرر false فتُنشأ هنا دفعة واحدة.
  if (!productsAlreadyCreated && plan.newProducts.length) {
    await tx.product.createMany({
      data: plan.newProducts.map((product) => ({
        id: product.id,
        tenantId,
        sku: product.sku || null,
        barcode: product.barcode || null,
        ...product.patch,
      })),
      skipDuplicates: true,
    });
  }

  if (plan.updates.length) {
    // صفوف الملف قد تكرر نفس الصنف؛ آخر صف يفوز، تماماً كما في مسار الدفعات السابق.
    // بدونه لا يمكن الجزم بأي صف يطبّقه UPDATE ... FROM unnest أخيراً.
    const latestById = new Map<string, PlannedProduct>();
    for (const product of plan.updates) {
      const current = latestById.get(product.id);
      if (!current || product.rowIndex > current.rowIndex) latestById.set(product.id, product);
    }
    const updates = [...latestById.values()];
    await tx.$executeRaw`
      UPDATE "Product" p SET
        "name" = u.name,
        "nameAr" = u.name_ar,
        "categoryId" = u.category_id,
        "salePrice" = u.sale_price,
        "purchasePrice" = u.purchase_price,
        "vatRate" = u.vat_rate,
        "unit" = u.unit::"ProductUnit",
        "reorderLevel" = u.reorder_level,
        "description" = u.description,
        "updatedAt" = NOW()
      FROM (
        SELECT * FROM unnest(
          ${updates.map((p) => String(p.id))}::text[]::uuid[],
          ${updates.map((p) => p.patch.name)}::text[],
          ${updates.map((p) => p.patch.nameAr)}::text[],
          ${updates.map((p) => p.patch.categoryId ? String(p.patch.categoryId) : null)}::text[]::uuid[],
          ${updates.map((p) => p.patch.salePrice)}::numeric[],
          ${updates.map((p) => p.patch.purchasePrice)}::numeric[],
          ${updates.map((p) => p.patch.vatRate)}::numeric[],
          ${updates.map((p) => p.patch.unit)}::text[],
          ${updates.map((p) => p.patch.reorderLevel)}::numeric[],
          ${updates.map((p) => p.patch.description)}::text[]
        ) AS t(id, name, name_ar, category_id, sale_price, purchase_price, vat_rate, unit, reorder_level, description)
      ) AS u
      WHERE p."id" = u.id AND p."tenantId" = ${tenantId}::uuid
    `;
  }

  if (stock.stocks.length) {
    const rows = stock.stocks;
    await tx.$executeRaw`
      INSERT INTO "Stock" ("id", "tenantId", "branchId", "productId", "quantity", "reserved", "updatedAt")
      SELECT u.id, ${tenantId}::uuid, ${branchId}::uuid, u.product_id, u.qty, 0, NOW()
      FROM unnest(
        ${rows.map((r) => String(r.id))}::text[]::uuid[],
        ${rows.map((r) => String(r.productId))}::text[]::uuid[],
        ${rows.map((r) => r.quantity)}::numeric[]
      ) AS u(id, product_id, qty)
      ON CONFLICT ("branchId", "productId")
      -- لا نسمح برصيد أقل من المحجوز، وإلا ظهر المتاح سالباً بعد الاستيراد.
      DO UPDATE SET "quantity" = GREATEST(EXCLUDED."quantity", "Stock"."reserved"), "updatedAt" = NOW()
    `;
  }

  if (stock.movements.length) {
    await tx.stockMovement.createMany({
      data: stock.movements.map((movement) => ({
        tenantId,
        branchId,
        productId: movement.productId,
        type: movement.type,
        quantity: movement.quantity,
        unitCost: movement.unitCost,
        reference: "IMPORT",
        note: `استيراد أصناف — صف ${movement.rowIndex + 1}`,
      })),
    });
  }
}
