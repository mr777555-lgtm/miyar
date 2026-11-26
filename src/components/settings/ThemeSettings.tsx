"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { DEFAULT_UI_THEME, mergeLoadedTheme, themeVars, type UiTheme } from "@/lib/theme";

const PRESETS: Array<{ label: string; theme: Pick<UiTheme, "accent" | "ink" | "paper"> }> = [
  { label: "الدفتر الصناعي", theme: { accent: "#c89937", ink: "#0f1b26", paper: "#f8f4ea" } },
  { label: "ليلي", theme: { accent: "#38bdf8", ink: "#0b1220", paper: "#e8eef5" } },
  { label: "زمردي", theme: { accent: "#059669", ink: "#10231c", paper: "#eef6f1" } },
  { label: "عنابي", theme: { accent: "#b91c1c", ink: "#241012", paper: "#f8eeee" } },
];

export function ThemeSettings() {
  const [theme, setTheme] = useState<UiTheme>({ ...DEFAULT_UI_THEME });
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const dirtyRef = useRef(false);

  useEffect(() => {
    fetch("/api/settings/theme")
      .then((response) => (response.ok ? response.json() : null))
      .then((data: UiTheme | null) => {
        setTheme((current) => mergeLoadedTheme(current, data, dirtyRef.current));
      })
      .catch(() => undefined);
  }, []);

  function patch(next: Partial<UiTheme>) {
    dirtyRef.current = true;
    setMessage("");
    setError("");
    setTheme((current) => ({ ...current, ...next }));
  }

  async function save() {
    setSaving(true);
    setMessage("");
    setError("");
    try {
      const response = await fetch("/api/settings/theme", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(theme),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error ?? "تعذّر حفظ الهوية");
        return;
      }
      setMessage("تم حفظ هوية الواجهة. تظهر على كل الصفحات بعد تحديث البيانات.");
    } catch {
      setError("تعذّر الاتصال بالخادم");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card space-y-5">
      <div>
        <p className="eyebrow">واجهة مِعْيار / IDENTITY</p>
        <h2 className="mt-1 font-display text-lg font-extrabold text-ink-900">تخصيص الهوية والألوان</h2>
        <p className="mt-1 text-xs leading-relaxed text-ink-500">
          تُطبَّق هذه الإعدادات على كل واجهة مِعْيار لهذه الشركة: الشريط الجانبي، العناوين، البطاقات، الأزرار، والطابع.
          التغيير محلي داخل قاعدة البيانات ولا يرسل أي شيء إلى خدمة خارجية.
        </p>
      </div>

      <div>
        <p className="label">قوالب جاهزة</p>
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="btn-soft !px-3 !py-1.5 !text-xs"
              onClick={() => patch(preset.theme)}
            >
              <span
                className="inline-block h-3 w-3 border border-ink-200"
                style={{ background: preset.theme.accent }}
              />
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {([
          ["accent", "اللون النحاسي / المميّز"],
          ["ink", "لون الحبر (الداكن)"],
          ["paper", "لون الورق (الفاتح)"],
        ] as const).map(([key, label]) => (
          <label key={key} className="block">
            <span className="label">{label}</span>
            <div className="flex items-center gap-2">
              <input
                type="color"
                className="h-10 w-12 cursor-pointer border border-ink-200 bg-paper-50 p-0.5"
                value={theme[key]}
                onChange={(event) => patch({ [key]: event.target.value })}
              />
              <input
                className="input font-mono"
                dir="ltr"
                value={theme[key]}
                onChange={(event) => patch({ [key]: event.target.value })}
              />
            </div>
          </label>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="label">اسم التطبيق</span>
          <input className="input" value={theme.appName} maxLength={60} onChange={(event) => patch({ appName: event.target.value })} />
        </label>
        <label className="block">
          <span className="label">الشعار النصي (حرف أو حرفان)</span>
          <input className="input" value={theme.logoText} maxLength={3} onChange={(event) => patch({ logoText: event.target.value })} />
        </label>
        <label className="block sm:col-span-2">
          <span className="label">الوصف أسفل الاسم</span>
          <input className="input" value={theme.tagline} maxLength={120} onChange={(event) => patch({ tagline: event.target.value })} />
        </label>
        <label className="block sm:col-span-2">
          <span className="label">مسار صورة الشعار (اختياري — محلي داخل التطبيق)</span>
          <input
            className="input font-mono"
            dir="ltr"
            placeholder="/brand/logo.png"
            value={theme.logoUrl}
            onChange={(event) => patch({ logoUrl: event.target.value })}
          />
        </label>
      </div>

      <div className="border border-ink-900/10 p-4" style={themeVars(theme) as CSSProperties}>
        <p className="eyebrow mb-3">معاينة مباشرة / LIVE PREVIEW</p>
        <div className="flex items-center gap-3 bg-ink-950 px-4 py-3 text-paper-50">
          <div className="grid h-10 w-10 place-items-center border border-brass-400 font-display text-lg font-extrabold text-brass-300">
            {theme.logoText || "م"}
          </div>
          <div>
            <p className="font-display font-extrabold">{theme.appName}</p>
            <p className="micro !text-ink-400">{theme.tagline}</p>
          </div>
        </div>
        <div className="mt-3 bg-paper-50 p-4">
          <p className="eyebrow">CARD / معاينة البطاقة</p>
          <p className="mt-1 text-sm font-bold text-ink-900">إجمالي المبيعات — 1,250.50 ر.س.</p>
          <button type="button" className="btn-primary mt-3 !py-1.5 !text-xs">زر أساسي</button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t border-ink-900/10 pt-4">
        <button className="btn-primary" onClick={() => void save()} disabled={saving}>
          {saving ? "جارٍ الحفظ…" : "حفظ الهوية"}
        </button>
        <button className="btn-soft" onClick={() => setTheme({ ...DEFAULT_UI_THEME })}>
          استعادة الافتراضي
        </button>
        {message && <p className="text-sm font-bold text-emerald-700">{message}</p>}
        {error && <p className="text-sm font-bold text-rose-700">{error}</p>}
      </div>
    </section>
  );
}
