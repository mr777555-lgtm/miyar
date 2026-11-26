/** فهارس مُحمّلة دفعة واحدة بدل استعلام لكل صف عند استيراد المنتجات. */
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
