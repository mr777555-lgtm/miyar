import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { calculateDocument } from "../src/lib/documents";

const root = path.resolve(__dirname, "..");
const source = (relative: string) => readFile(path.join(root, relative), "utf8");

async function main() {
  const engine = await source("pump-sizing/sizing_engine.py");
  assert.ok(engine.includes("quote_items: list[dict[str, Any]] = field(default_factory=list)"), "حقل بنود العرض مفقود من SizingResult");
  assert.ok(engine.includes("def _quote_items("), "دالة تنظيف البنود مفقودة من المحرك");
  const pricedConstructors = engine.split("quote_items=quote_items").length - 1;
  assert.ok(pricedConstructors >= 5, `عدد النتائج المُسعَّرة التي تمرر البنود: ${pricedConstructors}`);
  assert.ok(engine.includes('f"مضخة غاطسة'), "بنود الغاطس مفقودة");
  assert.ok(engine.includes('f"مضخة بوستر'), "بنود البوستر مفقودة");
  assert.ok(engine.includes('f"مضخة حريق'), "بنود الحريق مفقودة");
  assert.ok(engine.includes('("لوحة تحكم كهربائية'), "بنود اللوحة مفقودة");
  assert.ok(engine.includes('("أغشية التناضح'), "بنود التحلية مفقودة");

  const engineTests = await source("pump-sizing/test_engine.py");
  assert.ok(engineTests.includes("items_total - result.net_total"), "اختبار انحدار مجموع البنود مفقود");
  assert.ok(engineTests.includes("result.quote_items == []"), "منع بنود مالية في تقرير غير مُسعَّر مفقود");

  const app = await source("pump-sizing/app.py");
  assert.ok(app.includes('"quoteItems": ['), "سجل التشغيل لا يحفظ بنود العرض");
  assert.ok(app.includes('"priced": bool('), "سجل التشغيل لا يحفظ علم التسعير");
  assert.ok(app.includes('"netTotal": round('), "سجل التشغيل لا يحفظ الصافي");

  const runs = await source("src/lib/pump-runs.ts");
  assert.ok(runs.includes("export type PumpQuoteItem"), "نوع بنود العرض مفقود من قارئ السجل");
  assert.ok(runs.includes("cleanQuoteItems(parsed.quoteItems)"), "تنظيف بنود العرض غير مطبّق");
  assert.ok(runs.includes("parsed.tenantId !== tenantId"), "عزل الشركة مفقود من قارئ السجل");

  const runsRoute = await source("src/app/api/pump/runs/route.ts");
  assert.ok(runsRoute.includes('capability: "pump.use"'), "مسار النتائج محمي بصلاحية التصميم");
  assert.ok(runsRoute.includes("canManageQuotations"), "مسار النتائج لا يعيد حالة صلاحية العروض");
  assert.ok(runsRoute.includes('hasCapability('), "فحص صلاحية العروض مفقود من الخادم");

  const panel = await source("src/components/pump/PumpSizingPanel.tsx");
  assert.ok(panel.includes("<DesignQuotationCard"), "بطاقة التحويل غير ظاهرة في مكتب التصميم");

  const card = await source("src/components/pump/DesignQuotationCard.tsx");
  assert.ok(card.includes('fetch("/api/quotations"'), "البطاقة لا تستخدم مسار إنشاء العرض المحمي");
  assert.ok(card.includes("linesForRun(run)"), "البطاقة لا تحوّل بنود النتيجة إلى بنود مستند");
  assert.ok(card.includes("alreadyConverted"), "منع التحويل المزدوج المحلي مفقود");
  assert.ok(card.includes('disabled={!ready}'), "زر الإنشاء غير مقيد بحالة الصلاحية والبيانات");

  const args = [
    { itemName: "مضخة", quantity: 1, unitPrice: 1000, taxRate: 0.15 },
    { itemName: "كيبل", quantity: 1, unitPrice: 500, taxRate: 0.15 },
  ];
  const calc = calculateDocument(args, 0.15);
  assert.equal(calc.subtotal, 1500);
  assert.equal(calc.vatAmount, 225);
  assert.equal(calc.total, 1725);

  console.log("✅ ربط نتيجة التصميم بعروض الأسعار: بنود مُسعَّرة + صلاحيات + منع تحويل مزدوج");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
