import assert from "node:assert/strict";
import { DEFAULT_UI_THEME, mergeLoadedTheme, type UiTheme } from "../src/lib/theme";

async function main() {
  const saved: UiTheme = {
    ...DEFAULT_UI_THEME,
    appName: "اسم محفوظ",
    tagline: "وصف محفوظ",
    accent: "#123456",
  };

  // قبل أي تعديل من المستخدم تُطبَّق القيم المحفوظة كاملة.
  assert.deepEqual(mergeLoadedTheme({ ...DEFAULT_UI_THEME }, saved, false), saved);

  // إذا كتب المستخدم قبل اكتمال التحميل، لا تُستبدل حقوله ببيانات السيرفر.
  const typing: UiTheme = { ...DEFAULT_UI_THEME, appName: "مِعْيار جديد", tagline: "وصف جديد" };
  const merged = mergeLoadedTheme(typing, saved, true);
  assert.equal(merged.appName, "مِعْيار جديد");
  assert.equal(merged.tagline, "وصف جديد");
  assert.equal(merged.accent, "#123456", "الحقل الذي لم يمسّه المستخدم يأخذ القيمة المحفوظة");

  // غياب بيانات السيرفر لا يُفرغ ما كتبه المستخدم.
  assert.deepEqual(mergeLoadedTheme(typing, null, true), typing);

  console.log("✅ UI state: تحميل الهوية لا يكتب فوق إدخال المستخدم");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
