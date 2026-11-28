import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(__dirname, "..");

async function main() {
  const html = await readFile(path.join(root, "docs", "index.html"), "utf8");

  assert.ok(html.includes('<html lang="ar" dir="rtl">'), "الصفحة عربية RTL");
  assert.ok(html.includes('<meta charset="utf-8">'));
  assert.ok(html.includes('name="viewport"'));

  const notice = "جاهزية للاختبار — غير معتمد رسمياً";
  assert.ok(html.includes(notice), "عبارة الجاهزية إلزامية");

  for (const marker of [
    "نقاط بيع تعمل دون اتصال",
    "جاهزية الفوترة",
    "من التصميم إلى البيع",
    "محاسبة وسندات",
    "استيراد أصناف",
    "تحكم بالوصول",
    "الموارد البشرية",
    "نسخ احتياطي محلي",
  ]) {
    assert.ok(html.includes(marker), `قسم مفقود: ${marker}`);
  }

  assert.ok(html.includes("scripts\\start-miyaar.cmd"), "أمر التشغيل المحلي موجود");
  assert.ok(html.includes("http://localhost:3000"));
  assert.ok(html.includes("<strong>MIT</strong>"), "الترخيص معلن");
  assert.ok(html.includes("هذه الصفحة تعريفية فقط ولا تشغّل النظام"), "لا ادعاء بأن Pages يشغّل التطبيق");
  assert.ok(html.includes("location.pathname") && html.includes("https://github.com/"), "رابط المستودع يُبنى تلقائياً");
  assert.ok(html.includes("github\\.io"), "البناء يقتصر على GitHub Pages ولا يطبّق على معاينة محلية");

  assert.ok(!html.includes("SEED_ADMIN_PASSWORD"), "لا أسرار في الصفحة");
  assert.ok(!html.includes("postgresql://"), "لا اتصال قاعدة بيانات في الصفحة");
  assert.ok(!/<script\s+src=/i.test(html), "لا سكربتات خارجية");
  assert.ok(!/<link[^>]+href="https?:/i.test(html), "لا موارد خارجية");
  assert.ok(!/[\u0400-\u04FF]/.test(html), "لا حروف سيريلية دخيلة");

  console.log("✅ Pages: صفحة تعريفية عربية RTL بلا أسرار أو موارد خارجية");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
