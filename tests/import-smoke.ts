import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Prisma, PrismaClient } from "@prisma/client";
import {
  IMPORT_COMMIT_CHUNK,
  IMPORT_LOOKUP_CHUNK,
  IMPORT_MAX_BYTES,
  IMPORT_MAX_ROWS,
  IMPORT_PREVIEW_PAGE_SIZE,
} from "../src/lib/import-limits";
import { findExistingProducts } from "../src/lib/import-index";
import { parseImportError, parseProductFile } from "../src/lib/import-products";

const root = path.resolve(__dirname, "..");
const source = (relative: string) => readFile(path.join(root, relative), "utf8");

async function main() {
  // الحدود تتسع لعشرين ألف صنف وما فوق.
  assert.ok(IMPORT_MAX_ROWS >= 20_000);
  assert.ok(IMPORT_MAX_BYTES >= 20 * 1024 * 1024);
  assert.ok(IMPORT_COMMIT_CHUNK > 0 && IMPORT_COMMIT_CHUNK < IMPORT_MAX_ROWS);
  assert.ok(IMPORT_PREVIEW_PAGE_SIZE < IMPORT_COMMIT_CHUNK, "المعاينة لا تعرض كل الصفوف دفعة واحدة");

  const parseRoute = await source("src/app/api/products/import/parse/route.ts");
  assert.ok(parseRoute.includes("IMPORT_MAX_ROWS"));
  assert.ok(parseRoute.includes("IMPORT_MAX_BYTES"));
  assert.ok(!parseRoute.includes("MAX_ROWS = 500"));
  const commitRoute = await source("src/app/api/products/import/commit/route.ts");
  assert.ok(commitRoute.includes("max(IMPORT_MAX_ROWS)"));
  assert.ok(commitRoute.includes("IMPORT_COMMIT_CHUNK"));
  assert.ok(commitRoute.includes("timeout: IMPORT_TX_TIMEOUT_MS"));
  const page = await source("src/app/(dashboard)/products/import/page.tsx");
  assert.ok(page.includes("IMPORT_PREVIEW_PAGE_SIZE"));
  assert.ok(page.includes("<Pager"));

  // ملف CSV بعشرين ألف صف يُقرأ كاملاً بلا اقتطاع.
  const header = "sku,name,salePrice,quantity";
  const lines = Array.from({ length: 20_000 }, (_, i) => `BIG-${i + 1},Item ${i + 1},10,1`);
  const big = await parseProductFile(Buffer.from([header, ...lines].join("\n"), "utf8"), "big.csv");
  assert.equal(big.rows.length, 20_000);
  assert.equal(big.rows[19_999].sku, "BIG-20000");

  // البحث over الأصناف الموجودة على دفعات لا باستعلام OR ضخم.
  const sizes: number[] = [];
  const fakeClient = {
    product: {
      findMany: async ({ where }: { where: { sku?: { in: string[] }; barcode?: { in: string[] } } }) => {
        sizes.push(where.sku?.in.length ?? where.barcode?.in.length ?? 0);
        return [];
      },
    },
  } as unknown as Pick<PrismaClient, "product">;
  const skus = Array.from({ length: 12_000 }, (_, i) => `S-${i}`);
  const found = await findExistingProducts(
    fakeClient as unknown as Prisma.TransactionClient,
    "tenant",
    skus,
    [],
  );
  assert.deepEqual(found, []);
  assert.equal(sizes.length, Math.ceil(12_000 / IMPORT_LOOKUP_CHUNK));
  assert.ok(sizes.every((n) => n <= IMPORT_LOOKUP_CHUNK));

  // رسائل المحرك المعروفة تصل كما هي، وأي استثناء غير متوقع يُستبدل برسالة عامة.
  const known = parseImportError(new Error("ملف Excel لا يحتوي على أوراق عمل."));
  assert.equal(known.message, "ملف Excel لا يحتوي على أوراق عمل.");
  assert.deepEqual(known.log, { type: "Error" });

  const pdfKnown = parseImportError(new Error("تعذّر العثور على عامل قراءة PDF"));
  assert.equal(pdfKnown.message, "تعذّر العثور على عامل قراءة PDF");

  const secret = "EACCES: E:/supplier/private/price list.xls";
  const unknown = parseImportError(Object.assign(new Error(secret), { code: "ENOENT" }));
  assert.ok(!unknown.message.includes(secret), "لا يُعاد نص الاستثناء الخام");
  assert.ok(!unknown.message.includes("private"), "لا تُعاد مسارات الملفات");
  assert.deepEqual(unknown.log, { type: "Error", code: "ENOENT" });

  const nonError = parseImportError("boom");
  assert.deepEqual(nonError.log, { type: "unknown" });
  assert.ok(!nonError.message.includes("boom"));

  console.log("✅ Import: 20 ألف صف، دفعات آمنة، معاينة مقسّمة، وأخطاء قراءة مفهومة");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
