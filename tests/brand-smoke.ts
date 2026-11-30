import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QuotationSheet } from "../src/components/documents/QuotationSheet";

const root = resolve(__dirname, "..");
const read = (p: string) => readFileSync(resolve(root, p), "utf8");
const bytes = (p: string) => readFileSync(resolve(root, p));

function main() {
  const generator = read("scripts/generate-icons.mjs");
  const packageJson = JSON.parse(read("package.json"));
  const sw = read("public/sw.js");
  const iconsReadme = read("public/icons/README.md");
  const sheet = read("src/components/documents/QuotationSheet.tsx");
  const mapper = read("src/lib/quotation-sheet.ts");
  const page = read("src/app/(dashboard)/quotations/[id]/print/page.tsx");
  const list = read("src/app/(dashboard)/quotations/page.tsx");
  const api = read("src/app/api/quotations/[id]/route.ts");
  const theme = read("src/lib/theme.ts");

  // مولّد محلي واحد لكل الأيقونات — بلا أصول أو خطوط خارجية.
  assert.match(generator, /from "sharp"/);
  assert.match(generator, /function artwork\(maskable\)/);
  assert.match(generator, /const scale = maskable \? 0\.72 : 1/);
  assert.match(generator, /icon-192\.png/);
  assert.match(generator, /icon-512\.png/);
  assert.match(generator, /icon-maskable-512\.png/);
  assert.match(generator, /favicon\.ico/);
  assert.doesNotMatch(generator, /https?:\/\/(?!www\.w3\.org)/);
  assert.equal(packageJson.scripts["icons:generate"], "node scripts/generate-icons.mjs");
  assert.match(iconsReadme, /generate-icons\.mjs/);

  for (const name of ["icon-192.png", "icon-512.png", "icon-maskable-512.png", "favicon.ico"]) {
    assert.ok(existsSync(resolve(root, "public/icons", name)), `ICON_MISSING:${name}`);
  }
  const pngSize = (p: string) => {
    const buf = bytes(p);
    assert.equal(buf.toString("ascii", 1, 4), "PNG");
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  };
  assert.deepEqual(pngSize("public/icons/icon-192.png"), { width: 192, height: 192 });
  assert.deepEqual(pngSize("public/icons/icon-512.png"), { width: 512, height: 512 });
  assert.deepEqual(pngSize("public/icons/icon-maskable-512.png"), { width: 512, height: 512 });
  const ico = bytes("public/icons/favicon.ico");
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 7);
  assert.deepEqual(
    Array.from({ length: 7 }, (_, i) => ico.readUInt8(6 + i * 16) || 256),
    [16, 24, 32, 48, 64, 128, 256],
  );
  assert.match(sw, /CACHE = "miyar-shell-v3"/, "تغيير الأيقونة يستوجب إبطال ذاكرة العامل الخدمي");

  // قالب عرض السعر الجديد: هوية + حقول + تصميم كامل، ومعزول عن باقي المستندات.
  assert.match(sheet, /export interface QuotationSheetData extends DocumentSheetData/);
  assert.match(sheet, /data\.brand\.logoUrl/);
  assert.match(sheet, /سعر مُثبَّت/);
  assert.match(sheet, /المعادل بالريال/);
  assert.match(sheet, /الشروط والبنود/);
  assert.match(sheet, /اعتماد المورد/);
  assert.equal((sheet.match(/جاهزية للاختبار — غير معتمد رسمياً/g) ?? []).length, 2);
  assert.match(sheet, /variant === "thermal"/);
  assert.match(mapper, /quotationToDocument\(quotation, tenant\)/);
  assert.match(mapper, /sellerPhone|sellerEmail/);
  assert.match(mapper, /fxSource|fxEffectiveDate/);
  assert.match(page, /getUiTheme\(/);
  assert.match(page, /quotationToSheet\(quotation, tenant, theme\)/);
  assert.match(list, /QuotationSheet/);
  assert.match(list, /quotationToSheet\(/);
  assert.match(list, /fetch\("\/api\/settings\/theme"\)/);
  assert.match(api, /phone: true, email: true, city: true, region: true/);
  assert.match(theme, /function safeLogo/);
  assert.doesNotMatch(sheet + mapper, /https?:\/\/(?!www\.w3\.org)/);

  // تصيير فعلي للقالب: لا أخطاء JSX، والمعادل بالريال يظهر بعملة USD.
  const sample = {
    kindLabel: "عرض سعر", number: "QUO-2026-00001", statusLabel: "مرسل", tone: "info", issueDate: "2026/11/30",
    meta: [{ label: "صالح حتى", value: "2026/12/30", ltr: true }],
    sellerName: "شركة مِعْيار", sellerAddress: "الرياض", sellerVatNumber: "300000000000003",
    sellerPhone: "+966500000000", sellerEmail: "info@example.test",
    buyerName: "عميل تجريبي", buyerEmail: "buyer@example.test",
    lines: [{ name: "خدمة فحص", code: "SRV-1", quantity: 1, unitPrice: 100, taxAmount: 15, lineTotal: 115 }],
    subtotal: 100, discount: 0, vatRate: 0.15, vatAmount: 15, total: 115,
    documentCurrency: "USD", fxRateToSar: 3.75,
    fxSource: "قرار إدارة", fxEffectiveDate: "2026/11/20",
    notes: "ملاحظة", terms: "الدفع عند الاستلام",
    brand: { appName: "مِعْيار", tagline: "المعيار السعودي للفوترة", logoText: "م", logoUrl: "" },
  };
  const html = renderToStaticMarkup(
    createElement(QuotationSheet, { data: sample as unknown as Parameters<typeof QuotationSheet>[0]["data"] }),
  );
  assert.match(html, /عرض سعر/);
  assert.match(html, /المعادل بالريال/);
  assert.match(html, /431\.25/);
  assert.match(html, /جاهزية للاختبار — غير معتمد رسمياً/);
  assert.match(html, /info@example\.test/);
  assert.doesNotMatch(html, /NaN|undefined/);

  console.log("✅ هوية مِعْيار: أيقونة محلية مُولّدة + قالب عرض سعر جديد بالهوية والحقول");
}

main();
