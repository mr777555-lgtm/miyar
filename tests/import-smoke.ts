import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseImportError } from "../src/lib/import-products";

const root = path.resolve(__dirname, "..");
const source = (relative: string) => readFile(path.join(root, relative), "utf8");

async function main() {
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

  const route = await source("src/app/api/products/import/parse/route.ts");
  assert.ok(route.includes("parseImportError"), "مسار الرفع يجب أن يمرّر أخطاء القراءة عبر المُقيّد");
  assert.ok(route.includes("product_import_parse_failed"), "يُسجَّل فشل القراءة بنوعه فقط");
  assert.ok(route.includes("status: 422"), "فشل القراءة خطأ ملف وليس خطأً داخلياً");

  console.log("✅ Import parsing: أخطاء قراءة مفهومة وآمنة بدل INTERNAL_ERROR");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
