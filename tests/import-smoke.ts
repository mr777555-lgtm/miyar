import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Prisma, PrismaClient } from "@prisma/client";
import {
  IMPORT_COMMIT_CHUNK,
  IMPORT_LOOKUP_CHUNK,
  IMPORT_MAX_BYTES,
  IMPORT_MAX_ROWS,
} from "../src/lib/import-limits";
import { findExistingProducts } from "../src/lib/import-index";
import {
  guessProductMatrixFromLines,
  isScannedPdfText,
  parseImportError,
  parseProductFile,
} from "../src/lib/import-products";
import { PDF_IMPORT_APOLOGY, splitImportRows } from "../src/lib/import-validation";

const root = path.resolve(__dirname, "..");
const source = (relative: string) => readFile(path.join(root, relative), "utf8");

/** PDF بسيط بنص حقيقي (لا OCR) لمحاكاة قائمة مورد بلا صف عناوين. */
function simplePdf(lines: string[]): Buffer {
  const stream = `BT /F1 10 Tf 40 750 Td ${lines
    .map((line, i) => `${i ? "0 -18 Td " : ""}(${line.replace(/[()\\]/g, "\\$&")}) Tj`)
    .join(" ")} ET`;
  const pdf = `%PDF-1.4
1 0 obj
<< /Type /Catalog /Pages 2 0 R >>
endobj
2 0 obj
<< /Type /Pages /Kids [3 0 R] /Count 1 >>
endobj
3 0 obj
<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>
endobj
4 0 obj
<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>
endobj
5 0 obj
<< /Length ${Buffer.byteLength(stream, "latin1")} >>
stream
${stream}
endstream
endobj
trailer
<< /Root 1 0 R >>
%%EOF
`;
  return Buffer.from(pdf, "latin1");
}

async function main() {
  // الحدود تتسع لعشرين ألف صنف وما فوق.
  assert.ok(IMPORT_MAX_ROWS >= 20_000);
  assert.ok(IMPORT_MAX_BYTES >= 20 * 1024 * 1024);
  assert.ok(IMPORT_COMMIT_CHUNK > 0 && IMPORT_COMMIT_CHUNK < IMPORT_MAX_ROWS);

  const parseRoute = await source("src/app/api/products/import/parse/route.ts");
  assert.ok(parseRoute.includes("IMPORT_MAX_ROWS"));
  assert.ok(parseRoute.includes("IMPORT_MAX_BYTES"));
  assert.ok(!parseRoute.includes("MAX_ROWS = 500"));
  const commitRoute = await source("src/app/api/products/import/commit/route.ts");
  assert.ok(commitRoute.includes("max(IMPORT_MAX_ROWS)"));
  assert.ok(commitRoute.includes("IMPORT_COMMIT_CHUNK"));
  assert.ok(commitRoute.includes("timeout: IMPORT_TX_TIMEOUT_MS"));
  const page = await source("src/app/(dashboard)/products/import/page.tsx");
  assert.ok(page.includes("splitImportRows"));
  assert.ok(page.includes("حفظ ${valid.length} صنف"));
  assert.ok(!page.includes("معاينة تفصيلية"), "واجهة واحدة فقط بلا وضع معاينة ثانٍ");
  assert.ok(!page.includes("<Pager"), "لا توجد صفحات معاينة داخل الواجهة المختصرة");
  assert.ok(!page.includes("patch("), "لا تعديل داخل الصفحة؛ التصحيح في الملف");
  assert.ok(page.includes("PDF_IMPORT_APOLOGY"), "رسالة الاعتذار تظهر عند رفع PDF");
  assert.ok(page.includes("accept=\".xlsx,.xlsm,.csv,.pdf\""), "PDF يبقى مقبولاً؛ أضفنا تنبيهاً فقط");
  assert.ok(PDF_IMPORT_APOLOGY.includes("نعتذر"));

  // الصفوف الناقصة لا تعطّل الحفظ: تُفصل وتُبلَّغ عنها.
  const candidateRows = [
    { sourceRow: 1, name: "صالح", salePrice: 10, quantity: 1 },
    { sourceRow: 2, name: "  ", salePrice: 10, quantity: 1 },
    { sourceRow: 3, name: "بلا سعر", salePrice: null, quantity: 1 },
    { sourceRow: 4, name: "كمية سالبة", salePrice: 10, quantity: -1 },
  ];
  const split = splitImportRows(candidateRows);
  assert.deepEqual(split.valid.map((r) => r.sourceRow), [1]);
  assert.deepEqual(split.invalid.map((r) => r.sourceRow), [2, 3, 4]);

  // ملف CSV بعشرين ألف صف يُقرأ كاملاً بلا اقتطاع.
  const header = "sku,name,salePrice,quantity";
  const lines = Array.from({ length: 20_000 }, (_, i) => `BIG-${i + 1},Item ${i + 1},10,1`);
  const big = await parseProductFile(Buffer.from([header, ...lines].join("\n"), "utf8"), "big.csv");
  assert.equal(big.rows.length, 20_000);
  assert.equal(big.rows[19_999].sku, "BIG-20000");

  // PDF بلا صف عناوين: عملة بعد الرقم، أرقام عربية، رقم داخل الاسم، وصف برقم واحد.
  const guessedWarnings: string[] = [];
  const guessed = guessProductMatrixFromLines([
    "قائمة الأسعار 2026",
    "SKU-9 مضخة غاطسة 12 150 ر.س",
    "SKU-10 مضخة 5.5 حصان ١٢ ١٥٠",
    "SKU-11 كابل 3 45 SAR",
    "SKU-12 صمام 150",
    "صفحة 1 من 1",
  ], guessedWarnings);
  assert.deepEqual(guessed[0], ["sku", "name", "quantity", "salePrice"]);
  assert.deepEqual(guessed[1], ["SKU-9", "مضخة غاطسة", "12", "150"]);
  assert.deepEqual(guessed[2], ["SKU-10", "مضخة 5.5 حصان", "12", "150"]);
  assert.deepEqual(guessed[3], ["SKU-11", "كابل", "3", "45"]);
  assert.deepEqual(guessed[4], ["SKU-12", "صمام", "0", "150"]);
  assert.equal(guessed.length, 5);
  assert.ok(guessedWarnings.some((w) => w.includes("برقم واحد فقط")));

  // PDF مصوّر: أرقام صفوف كثيرة بلا نص حقيقي يُشخَص بدقة بدل رسالة تحليل عامة.
  assert.equal(isScannedPdfText([
    "-- 1 of 70 --", "Page 1 of 68", "-- 2 of 70 --", "Page 2 of 68",
    "-- 3 of 70 --", "Page 3 of 68",
  ]), true);
  assert.equal(isScannedPdfText(["sku,name", "SKU-1,Item,10"]), false);
  const scanned = parseImportError(new Error("ملف PDF مصوّر ولا يحتوي نصاً قابلاً للقراءة. استخدم Excel أو CSV، أو حوّل الملف بـOCR قبل الاستيراد."));
  assert.ok(scanned.message.includes("بـOCR"));
  assert.throws(
    () => guessProductMatrixFromLines(["لا توجد أرقام هنا", "صفحة 1"], []),
    /تعذّر تحليل جدول المنتجات من ملف PDF/,
  );

  // نفس الحالة من ملف PDF حقيقي: عملة بعد الرقم كانت تُسقط الصف نهائياً.
  const pdfResult = await parseProductFile(
    simplePdf(["Vendor list 2026", "IMPORT-PDF-1 Pump 12 150 SAR", "IMPORT-PDF-2 Valve 4 85 SAR"]),
    "vendor.pdf",
  );
  assert.equal(pdfResult.rows.length, 2);
  assert.deepEqual(
    pdfResult.rows.map((r) => [r.sku, r.salePrice, r.quantity]),
    [["IMPORT-PDF-1", 150, 12], ["IMPORT-PDF-2", 85, 4]],
  );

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

  console.log("✅ Import: 20 ألف صف، دفعات آمنة، واجهة واحدة تحفظ الصالح وتتخطى الناقص");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
