import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function read(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

function main() {
  const doc = read("docs/BENCHMARK_2026.md");
  const roadmap = read("docs/ROADMAP.md");

  // الأنظمة الستة المطلوبة موجودة صراحةً في المقارنة
  for (const name of [
    "Odoo 20", "QuickBooks", "NetSuite", "Zoho Books", "قيود Qoyod", "دفترة Daftra",
  ]) {
    assert.ok(doc.includes(name), `النظام ${name} مفقود من المقارنة`);
  }

  // لا يجوز أن تتحول الوثيقة إلى ادعاء اعتماد رسمي لمِعْيار
  assert.match(doc, /جاهزية للاختبار — غير معتمد رسمياً/);
  assert.match(doc, /يُمنع/);
  assert.match(doc, /لا تُترجم/);

  // كل المصادر روابط HTTPS، بلا مصدر `http://` غير آمن
  const links = [...doc.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)].map((match) => match[1]);
  assert.ok(links.length >= 25, `عدد المصادر غير كافٍ: ${links.length}`);
  assert.equal(links.every((link) => link.startsWith("https://")), true, "هناك رابط غير HTTPS");

  // أرقام التقييمات المرصودة يجب أن تبقى مصحوبة بعدد المراجعات
  assert.match(doc, /8\.6\/10 \(201\)/);
  assert.match(doc, /4\.4\/5 \(589\)/);
  assert.match(doc, /0 مراجعة/);

  // خارطة الطريق تشير إلى الوثيقة الجديدة
  assert.match(roadmap, /BENCHMARK_2026\.md/);

  console.log("✅ Benchmark: ستة أنظمة + مصادر HTTPS + وصف امتثال صادق: OK");
}

try {
  main();
} catch (error) {
  console.error(error);
  process.exit(1);
}
