import assert from "node:assert/strict";
import { readFile, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  DEFAULT_UI_THEME,
  THEME_PRESETS,
  parseTheme,
  themeCss,
  themeVars,
  type UiTheme,
} from "../src/lib/theme";
import { getPumpRuns } from "../src/lib/pump-runs";

const root = path.resolve(__dirname, "..");
const source = (relative: string) => readFile(path.join(root, relative), "utf8");

async function main() {
  // القيم الافتراضية صالحة ولا تُعدَّل بالمرجع
  assert.equal(DEFAULT_UI_THEME.accent, "#c89937");
  const fallback = parseTheme(null);
  assert.deepEqual(fallback, DEFAULT_UI_THEME);
  assert.notEqual(fallback, DEFAULT_UI_THEME);
  assert.ok(!fallback.navHidden.includes("/settings"), "لا يجوز إخفاء الإعدادات افتراضياً");

  // الألوان غير الصالحة والروابط الخارجية تُرفض (fail-closed)
  const unsafe = parseTheme(JSON.stringify({
    accent: "javascript:alert(1)",
    ink: "red",
    paper: "#ffffff",
    appName: "x".repeat(500),
    tagline: "،".repeat(300),
    logoText: "ميم",
    logoUrl: "//evil.example/logo.png",
  }));
  assert.equal(unsafe.accent, DEFAULT_UI_THEME.accent);
  assert.equal(unsafe.ink, DEFAULT_UI_THEME.ink);
  assert.equal(unsafe.paper, "#ffffff");
  assert.equal(unsafe.appName.length, 60);
  assert.equal(unsafe.logoText, "ميم");
  assert.equal(unsafe.logoUrl, "");

  assert.equal(parseTheme("{not json").appName, DEFAULT_UI_THEME.appName);

  // الحقول الموسّعة: القيم خارج النطاق أو غير المعروفة تُستبدل بالافتراضية
  const hostile = parseTheme(JSON.stringify({
    ...DEFAULT_UI_THEME,
    success: "url(javascript:alert(1))",
    warning: "#fff",
    danger: "#12345g",
    link: "#1d4ed8",
    surface: "#fdfbf6",
    line: "#e7e2d6",
    fontSize: 999,
    lineHeight: "1.5",
    radius: -8,
    density: "huge",
    navHidden: ["javascript:alert(1)", "/settings", "/unknown-page", "/dashboard", "/dashboard"],
  }));
  assert.equal(hostile.success, DEFAULT_UI_THEME.success);
  assert.equal(hostile.warning, DEFAULT_UI_THEME.warning);
  assert.equal(hostile.danger, DEFAULT_UI_THEME.danger);
  assert.equal(hostile.fontSize, 20, "القيمة الرقمية الخارجة تُقيَّد إلى الحد الأعلى");
  assert.equal(hostile.lineHeight, DEFAULT_UI_THEME.lineHeight, "النص بدل الرقم يُستبدل بالافتراضي");
  assert.equal(hostile.radius, 0, "القيمة الرقمية الخارجة تُقيَّد إلى الحد الأدنى");
  assert.equal(hostile.density, DEFAULT_UI_THEME.density);
  assert.deepEqual(hostile.navHidden, ["/dashboard"], "معروف واحد فقط، وبلا تكرار أو صفحة إعدادات");

  const custom: UiTheme = parseTheme(JSON.stringify({
    ...DEFAULT_UI_THEME,
    accent: "#2563eb",
    success: "#16a34a",
    warning: "#d97706",
    danger: "#dc2626",
    link: "#4f46e5",
    surface: "#ffffff",
    line: "#d4d4d8",
    fontSize: 18,
    lineHeight: 1.8,
    radius: 12,
    density: "compact",
    navHidden: ["/pos"],
  }));
  assert.equal(custom.fontSize, 18);
  assert.equal(custom.density, "compact");
  assert.deepEqual(custom.navHidden, ["/pos"]);

  // متغيرات CSS مولّدة بالكامل وقابلة للاستخدام مع صيغة /opacity في Tailwind
  const vars = themeVars(DEFAULT_UI_THEME);
  assert.equal(vars["--c-brass-400"], "200 153 55");
  assert.equal(vars["--c-ink-900"], "15 27 38");
  assert.equal(vars["--c-paper-100"], "248 244 234");
  for (const [key, value] of Object.entries(vars)) {
    assert.match(key, /^--c-(brass|ink|paper|brand|success|warning|danger|link|surface|line)-\d+$|^--ui-(font-size|line-height|radius)$/);
    if (key.startsWith("--c-")) {
      assert.match(value, /^\d{1,3} \d{1,3} \d{1,3}$/);
      for (const channel of value.split(" ")) {
        assert.ok(Number(channel) >= 0 && Number(channel) <= 255);
      }
    }
  }
  assert.equal(vars["--ui-font-size"], "16px");
  assert.equal(vars["--ui-line-height"], "1.5");
  assert.equal(vars["--ui-radius"], "2px");
  assert.equal(themeVars(custom)["--c-success-400"], "22 163 74");
  assert.equal(themeVars({ ...DEFAULT_UI_THEME, accent: "#059669" })["--c-ink-900"], vars["--c-ink-900"]);

  const css = themeCss(DEFAULT_UI_THEME);
  assert.ok(css.startsWith(":root{") && css.endsWith("}"));
  assert.equal((css.match(/--c-/g) ?? []).length, Object.keys(vars).filter((key) => key.startsWith("--c-")).length);
  assert.match(css, /--ui-font-size:16px/);
  assert.doesNotMatch(css, /javascript:|url\(|</, "لا حقن في ورقة الأنماط");

  assert.equal(THEME_PRESETS.length >= 6, true);
  assert.ok(THEME_PRESETS.every((preset) => Object.keys(preset.colors).length === 9));

  // المحرر الشامل: ألوان موسّعة، خطوط/كثافة، تطبيق فوري، قوالب واستيراد/تصدير، وإخفاء القائمة
  const editor = await source("src/components/settings/ThemeSettings.tsx");
  for (const key of ["accent", "ink", "paper", "success", "warning", "danger", "link", "surface", "line"]) {
    assert.ok(editor.includes(`["${key}",`), `لون مفقود في المحرر: ${key}`);
  }
  for (const marker of [
    "type=\"range\" min={13}", "type=\"range\" min={1.2}", "type=\"range\" min={0}",
    "DENSITIES", "apply(next", "setTheme(next)", "exportTheme", "importTheme",
    "PROTECTED_NAV_HREFS", "toggleNav", "btn-soft !px-3 !py-1.5 !text-xs",
  ]) {
    assert.ok(editor.includes(marker), `عنصر تحكم مفقود: ${marker}`);
  }
  const provider = await source("src/components/layout/ThemeProvider.tsx");
  assert.match(provider, /themeCss\(theme\)/);
  assert.match(provider, /data-density=\{theme\.density\}/);
  assert.match(provider, /className="contents"/);
  const sidebar = await source("src/components/layout/SidebarNav.tsx");
  assert.match(sidebar, /theme\.navHidden/);
  assert.match(sidebar, /NAV_GROUPS/);
  assert.match(sidebar, /useUiTheme\(\)/);
  const api = await source("src/app/api/settings/theme/route.ts");
  assert.match(api, /fontSize: z\.number\(\)\.int\(\)\.min\(13\)\.max\(20\)/);
  assert.match(api, /density: z\.enum/);
  assert.match(api, /PROTECTED_NAV_HREFS/);
  assert.match(api, /capability: "settings\.manage"/);
  const tailwind = await source("tailwind.config.ts");
  for (const name of ["success", "warning", "danger", "link", "surface", "line"]) {
    assert.match(tailwind, new RegExp(`themed\\("${name}"`));
  }
  const cssFile = await source("src/app/globals.css");
  assert.match(cssFile, /font-size: var\(--ui-font-size/);
  assert.match(cssFile, /line-height: var\(--ui-line-height/);
  assert.match(cssFile, /border-radius: var\(--ui-radius/);
  assert.match(cssFile, /\[data-density="compact"\]/);

  // سجل التصميم معزول حسب الشركة حتى لو احتوى على صفوف من مستأجرين آخرين
  const file = path.join(os.tmpdir(), `miyar-runs-${process.pid}.jsonl`);
  const rows = [
    { tenantId: "tenant-a", section: "fire", quoteNo: "Q-1", client: "أ", kpis: [], at: "2026-01-01T00:00:00Z" },
    { tenantId: "tenant-b", section: "solar", quoteNo: "Q-2", client: "ب", kpis: [], at: "2026-01-02T00:00:00Z" },
    { tenantId: "tenant-a", section: "panel", quoteNo: "Q-3", client: "ج", kpis: [], at: "2026-01-03T00:00:00Z" },
    { tenantId: "tenant-a", section: "broken" },
  ];
  try {
    await writeFile(file, rows.map((row) => JSON.stringify(row)).join("\n") + "\n", "utf8");
    process.env.PUMP_RUNS_FILE = file;
    const tenantARuns = await getPumpRuns("tenant-a");
    assert.deepEqual(tenantARuns.map((row) => row.quoteNo), ["Q-3", "Q-1"]);
    assert.ok(tenantARuns.every((row) => row.tenantId === "tenant-a"));
    assert.equal(tenantARuns[0].section, "panel");
    assert.equal((await getPumpRuns("tenant-b")).length, 1);
  } finally {
    delete process.env.PUMP_RUNS_FILE;
    await unlink(file).catch(() => undefined);
  }

  console.log("✅ Theme studio: ألوان موسّعة وخطوط وكثافة وتطبيق فوري وقوالب وخريطة قائمة آمنة");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
