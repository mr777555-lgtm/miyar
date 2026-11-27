import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";

const root = path.resolve(__dirname, "..");
const source = (relative: string) => readFile(path.join(root, relative), "utf8");

async function main() {
  // الملف مُرفق كما هو: معادلاته الأصلية لا تُعاد كتابتها على الخادم.
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(path.join(root, "assets", "design-office", "amper-cable.xlsx"));
  assert.ok(workbook.worksheets.length >= 1);
  const sheet = workbook.getWorksheet("ورقة1") ?? workbook.worksheets[0];
  assert.ok(sheet, "شيت المعادلات موجود");
  const formula = (address: string) =>
    (sheet!.getCell(address).value as { formula?: string } | undefined)?.formula;
  assert.equal(formula("B9"), "E7*D7*B7/1000");
  assert.equal(formula("B10"), "B9/2");
  assert.equal(formula("O7"), "1000/60");

  const route = await source("src/app/api/pump/sheet/route.ts");
  assert.ok(route.includes('capability: "pump.use"'), "التنزيل محصور بصلاحية مكتب التصميم");
  assert.ok(route.includes("content-disposition"));
  assert.ok(route.includes("amper-cable.xlsx"));
  assert.ok(route.includes("filename*=UTF-8"), "اسم الملف العربي مُرمّز في الترويسة");

  const panel = await source("src/components/pump/PumpSizingPanel.tsx");
  assert.ok(panel.includes('href="/api/pump/sheet"'));
  assert.ok(panel.includes("تنزيل شيت الأمبير والكيبل"));

  console.log("✅ Pump sheet: معادلات أصلية + تنزيل محمي بصلاحية مكتب التصميم");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
