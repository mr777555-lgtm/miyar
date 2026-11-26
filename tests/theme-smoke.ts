import assert from "node:assert/strict";
import { unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  DEFAULT_UI_THEME,
  parseTheme,
  themeCss,
  themeVars,
  type UiTheme,
} from "../src/lib/theme";
import { getPumpRuns } from "../src/lib/pump-runs";

async function main() {
  // القيم الافتراضية صالحة ولا تُعدَّل بالمرجع
  assert.equal(DEFAULT_UI_THEME.accent, "#c89937");
  const fallback = parseTheme(null);
  assert.deepEqual(fallback, DEFAULT_UI_THEME);
  assert.notEqual(fallback, DEFAULT_UI_THEME);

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

  // متغيرات CSS مولّدة بالكامل وقابلة للاستخدام مع صيغة /opacity في Tailwind
  const vars = themeVars(DEFAULT_UI_THEME);
  assert.equal(vars["--c-brass-400"], "200 153 55");
  assert.equal(vars["--c-ink-900"], "15 27 38");
  assert.equal(vars["--c-paper-100"], "248 244 234");
  for (const [key, value] of Object.entries(vars)) {
    assert.match(key, /^--c-(brass|ink|paper|brand)-\d+$/);
    assert.match(value, /^\d{1,3} \d{1,3} \d{1,3}$/);
    for (const channel of value.split(" ")) {
      assert.ok(Number(channel) >= 0 && Number(channel) <= 255);
    }
  }
  const css = themeCss(DEFAULT_UI_THEME);
  assert.ok(css.startsWith(":root{") && css.endsWith("}"));
  assert.equal((css.match(/--c-/g) ?? []).length, Object.keys(vars).length);

  // تغيير اللون المميّز يغيّر اللوحة دون أن يكسر بقية الألوان
  const green: UiTheme = { ...DEFAULT_UI_THEME, accent: "#059669" };
  assert.equal(themeVars(green)["--c-brass-400"], "5 150 105");
  assert.equal(themeVars(green)["--c-ink-900"], vars["--c-ink-900"]);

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

  console.log("✅ Theme/branding + pump-run isolation: OK");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
