import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildImportIndex, indexedProductId, registerProduct, registerStock } from "../src/lib/import-index";
import { paginationMeta, parsePaging } from "../src/lib/pagination";

function source(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

function main() {
  // حدود صارحة: لا صفحة صفرية ولا سحب آلاف الصفوف دفعة واحدة
  assert.deepEqual(parsePaging(new URLSearchParams("")), { page: 1, take: 200, skip: 0 });
  assert.deepEqual(parsePaging(new URLSearchParams("page=3&limit=50")), { page: 3, take: 50, skip: 100 });
  assert.deepEqual(parsePaging(new URLSearchParams("page=-4&limit=99999"), 200, 500), { page: 1, take: 500, skip: 0 });
  assert.deepEqual(paginationMeta(431, { page: 2, take: 200, skip: 200 }), {
    page: 2, pageSize: 200, total: 431, totalPages: 3,
  });

  // فهارس الاستيراد: منتج يُعرف بالـSKU أو الباركود، والصفوف المكررة ترى الرصيد المحدَّث
  const index = buildImportIndex(
    [{ id: "p1", sku: "A-1", barcode: "1234" }],
    [{ id: "c1", code: "أدوات" }],
    [{ productId: "p1", quantity: "7.5" }],
  );
  assert.equal(indexedProductId(index, "A-1", ""), "p1");
  assert.equal(indexedProductId(index, "", "1234"), "p1");
  assert.equal(indexedProductId(index, "missing", ""), null);
  assert.equal(index.categories.get("أدوات"), "c1");
  assert.equal(index.stocks.get("p1"), 7.5);
  registerProduct(index, { id: "p2", sku: "A-2", barcode: null });
  registerStock(index, "p2", 3);
  assert.equal(indexedProductId(index, "A-2", ""), "p2");
  assert.equal(index.stocks.get("p2"), 3);

  const commit = source("src/app/api/products/import/commit/route.ts");
  for (const pattern of ["tx.product.findFirst", "tx.category.findFirst", "tx.stock.findUnique"]) {
    assert.equal(commit.includes(pattern), false, `استعلام N+1 ما زال في الاستيراد: ${pattern}`);
  }
  assert.match(commit, /buildImportIndex/);
  assert.match(commit, /planStockChanges\(plan\.products, initialStocks\)/);
  assert.match(commit, /applyImportBatch\(/);

  for (const path of ["src/app/api/products/route.ts", "src/app/api/inventory/route.ts", "src/app/api/users/route.ts"]) {
    const file = source(path);
    assert.match(file, /parsePaging/, `لا حدود للقائمة في ${path}`);
    assert.match(file, /take: paging\.take/, `لا take في ${path}`);
    assert.match(file, /paginationMeta/, `لا بيانات صفحات في ${path}`);
  }

  const compliance = source("src/app/api/compliance/route.ts");
  assert.equal(compliance.includes("signedXml: true"), false, "قائمة الامتثال ما زالت تُحمّل نصوص XML");
  assert.match(compliance, /signedXml: \{ not: null \}/);
  assert.match(compliance, /chainWindow/);

  const schema = source("prisma/schema.prisma");
  assert.match(schema, /@@index\(\[tenantId, branchId\]\)/);
  assert.match(schema, /@@index\(\[tenantId, branchId, icv\]\)/);

  const pos = source("src/app/(dashboard)/pos/page.tsx");
  assert.match(pos, /encodeURIComponent\(q\)/, "بحث POS لا يصل إلى الخادم");

  console.log("✅ Performance: حدود صفحات + فهارس استيراد + امتثال أخف + بحث POS على الخادم: OK");
}

try {
  main();
} catch (error) {
  console.error(error);
  process.exit(1);
}
