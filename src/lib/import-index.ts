/** فهارس مُحمّلة دفعة واحدة بدل استعلام لكل صف عند استيراد المنتجات. */
import type { Prisma, PrismaClient } from "@prisma/client";
import { IMPORT_LOOKUP_CHUNK } from "@/lib/import-limits";

export type IndexedProduct = { id: string; sku: string | null; barcode: string | null };
export type IndexedCategory = { id: string; code: string | null };
export type IndexedStock = { productId: string; quantity: string | number | { toString(): string } };

export type ImportIndex = {
  products: Map<string, string>; // sku:/barcode: → productId
  categories: Map<string, string>; // code → categoryId
  stocks: Map<string, number>; // productId → الكمية الحالية
};

function addKey(map: Map<string, string>, key: string | null | undefined, id: string, prefix: string): void {
  if (!key) return;
  map.set(`${prefix}${key}`, id);
}

export function buildImportIndex(
  products: IndexedProduct[],
  categories: IndexedCategory[],
  stocks: IndexedStock[],
): ImportIndex {
  const productIds = new Map<string, string>();
  for (const product of products) {
    addKey(productIds, product.sku, product.id, "sku:");
    addKey(productIds, product.barcode, product.id, "barcode:");
  }
  const categoryIds = new Map<string, string>();
  for (const category of categories) {
    if (category.code) categoryIds.set(category.code, category.id);
  }
  const stockQuantities = new Map<string, number>();
  for (const stock of stocks) stockQuantities.set(stock.productId, Number(stock.quantity));
  return { products: productIds, categories: categoryIds, stocks: stockQuantities };
}

export function indexedProductId(index: ImportIndex, sku: string, barcode: string): string | null {
  if (sku) {
    const match = index.products.get(`sku:${sku}`);
    if (match) return match;
  }
  if (barcode) {
    const match = index.products.get(`barcode:${barcode}`);
    if (match) return match;
  }
  return null;
}

export function registerProduct(index: ImportIndex, product: IndexedProduct): void {
  addKey(index.products, product.sku, product.id, "sku:");
  addKey(index.products, product.barcode, product.id, "barcode:");
}

export function registerStock(index: ImportIndex, productId: string, quantity: number): void {
  index.stocks.set(productId, quantity);
}

type ProductLookupClient = Prisma.TransactionClient | Pick<PrismaClient, "product">;

/**
 * البحث عن الأصناف الموجودة على دفعات: لا نبني استعلاماً بـ50 ألف شرط OR،
 * ولا نتجاوز حد معاملات PostgreSQL في الملفات الكبيرة.
 */
export async function findExistingProducts(
  client: ProductLookupClient,
  tenantId: string,
  skus: string[],
  barcodes: string[],
): Promise<IndexedProduct[]> {
  const found = new Map<string, IndexedProduct>();
  const select = { id: true, sku: true, barcode: true } as const;

  for (let i = 0; i < skus.length; i += IMPORT_LOOKUP_CHUNK) {
    const rows = await client.product.findMany({
      where: { tenantId, sku: { in: skus.slice(i, i + IMPORT_LOOKUP_CHUNK) } },
      select,
    });
    for (const row of rows) found.set(row.id, row);
  }
  for (let i = 0; i < barcodes.length; i += IMPORT_LOOKUP_CHUNK) {
    const rows = await client.product.findMany({
      where: { tenantId, barcode: { in: barcodes.slice(i, i + IMPORT_LOOKUP_CHUNK) } },
      select,
    });
    for (const row of rows) found.set(row.id, row);
  }
  return [...found.values()];
}
