"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useUiTheme } from "@/components/layout/ThemeProvider";
import { NAV_GROUPS, PROTECTED_NAV_HREFS } from "@/lib/navigation";
import {
  DEFAULT_UI_THEME,
  THEME_PRESETS,
  parseTheme,
  type ThemeDensity,
  type UiTheme,
} from "@/lib/theme";

const HEX = /^#[0-9a-fA-F]{6}$/;

const COLORS: Array<[keyof UiTheme, string]> = [
  ["accent", "اللون المميّز"],
  ["ink", "الحبر (الداكن)"],
  ["paper", "الورق (الخلفية العامة)"],
  ["success", "النجاح"],
  ["warning", "التحذير"],
  ["danger", "الخطأ والرفض"],
  ["link", "الروابط"],
  ["surface", "خلفية البطاقات والحقول"],
  ["line", "الحدود"],
];

const DENSITIES: Array<{ value: ThemeDensity; label: string }> = [
  { value: "compact", label: "مضغوط" },
  { value: "comfortable", label: "مريح" },
  { value: "spacious", label: "واسع" },
];

function swatch(theme: Pick<UiTheme, "accent" | "success" | "danger">) {
  return (
    <span className="flex items-center gap-1" aria-hidden>
      {(["accent", "success", "danger"] as const).map((key) => (
        <span key={key} className="h-3 w-3 border border-ink-900/10" style={{ background: theme[key] }} />
      ))}
    </span>
  );
}

export function ThemeSettings() {
  const router = useRouter();
  const { setTheme } = useUiTheme();
  const [draft, setDraft] = useState<UiTheme>(() => parseTheme(JSON.stringify(DEFAULT_UI_THEME)));
  const [saved, setSaved] = useState<UiTheme>(() => parseTheme(JSON.stringify(DEFAULT_UI_THEME)));
  const [hexInputs, setHexInputs] = useState<Partial<Record<keyof UiTheme, string>>>({});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const dirtyRef = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/settings/theme")
      .then((response) => (response.ok ? response.json() : null))
      .then((data: UiTheme | null) => {
        const clean = parseTheme(JSON.stringify(data));
        setSaved(clean);
        if (!dirtyRef.current) {
          setDraft(clean);
          setTheme(clean);
        }
      })
      .catch(() => undefined);
  }, [setTheme]);

  /** أي تعديل يُطبَّق فوراً على التطبيق كله؛ الحفظ وحده يُبقيه بعد تحديث الصفحة. */
  function apply(next: UiTheme, markDirty = true) {
    if (markDirty) dirtyRef.current = true;
    setMessage("");
    setError("");
    setDraft(next);
    setTheme(next);
  }

  function patch(next: Partial<UiTheme>) {
    apply(parseTheme(JSON.stringify({ ...draft, ...next })));
  }

  function colorChange(key: keyof UiTheme, value: string) {
    setHexInputs((current) => ({ ...current, [key]: value }));
    if (HEX.test(value)) patch({ [key]: value });
  }

  function toggleNav(href: string) {
    const hidden = draft.navHidden.includes(href)
      ? draft.navHidden.filter((item) => item !== href)
      : [...draft.navHidden, href];
    patch({ navHidden: hidden });
  }

  function applyPreset(index: number) {
    const preset = THEME_PRESETS[index];
    apply(parseTheme(JSON.stringify({ ...draft, ...preset.colors })));
  }

  async function save() {
    setSaving(true);
    setMessage("");
    setError("");
    try {
      const response = await fetch("/api/settings/theme", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(draft),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error ?? "تعذّر حفظ الهوية");
        return;
      }
      const clean = parseTheme(JSON.stringify(data.theme));
      dirtyRef.current = false;
      setSaved(clean);
      setDraft(clean);
      setTheme(clean);
      setHexInputs({});
      setMessage("تم الحفظ وتطبيق الهوية على كل صفحات هذه الشركة.");
      router.refresh();
    } catch {
      setError("تعذّر الاتصال بالخادم");
    } finally {
      setSaving(false);
    }
  }

  function exportTheme() {
    try {
      const blob = new Blob([JSON.stringify(draft, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "miyar-theme.json";
      link.click();
      URL.revokeObjectURL(url);
      setMessage("تم تصدير نسخة من الهوية — احفظها في مكان محلي آمن.");
    } catch {
      setError("تعذّر تصدير الهوية في هذا المتصفح");
    }
  }

  async function importTheme(file: File | undefined) {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      // الملف المستورد غير موثوق: التنظيف يرفض الألوان والمسارات والحقول غير الصالحة.
      apply(parseTheme(JSON.stringify(parsed)));
      setHexInputs({});
      setMessage("تم استيراد الهوية ومعاينتها فوراً — راجعها ثم اضغط حفظ.");
    } catch {
      setError("ملف الهوية غير صالح");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  return (
    <section className="card space-y-6">
      <div>
        <p className="eyebrow">واجهة مِعْيار / IDENTITY STUDIO</p>
        <h2 className="mt-1 font-display text-lg font-extrabold text-ink-900">تصميم الواجهة وألوانها</h2>
        <p className="mt-1 text-xs leading-relaxed text-ink-500">
          كل تعديل يظهر فوراً على الشريط الجانبي والبطاقات والجداول والأزرار والحالات في كل صفحات هذه الشركة.
          الحفظ في قاعدة البيانات المحلية فقط، ولا تُحمَّل أي موارد خارجية.
          إخفاء عناصر القائمة تجميل فقط؛ الصلاحيات الحقيقية يقرّرها الخادم.
        </p>
        <p className={`mt-2 text-[11px] font-bold ${dirty ? "text-warning-700" : "text-success-700"}`}>
          {dirty ? "● معاينة غير محفوظة — اضغط حفظ للاحتفاظ بها" : "● الهوية المحفوظة مطبَّقة"}
        </p>
      </div>

      <div>
        <p className="label">قوالب جاهزة</p>
        <div className="flex flex-wrap gap-2">
          {THEME_PRESETS.map((preset, index) => (
            <button
              key={preset.id}
              type="button"
              className="btn-soft !px-3 !py-1.5 !text-xs"
              onClick={() => applyPreset(index)}
            >
              {swatch(preset.colors)}
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="label">الألوان — 9 لوحات قابلة للضبط</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {COLORS.map(([key, label]) => (
            <label key={key} className="block">
              <span className="label">{label}</span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label={`${label} — منتقي اللون`}
                  className="h-10 w-12 cursor-pointer border border-line-300 bg-surface-50 p-0.5"
                  value={draft[key] as string}
                  onChange={(event) => {
                    setHexInputs((current) => ({ ...current, [key]: event.target.value }));
                    patch({ [key]: event.target.value });
                  }}
                />
                <input
                  className="input font-mono !py-2"
                  dir="ltr"
                  aria-label={`${label} — كود اللون`}
                  value={hexInputs[key] ?? draft[key]}
                  onChange={(event) => colorChange(key, event.target.value)}
                  onBlur={() =>
                    setHexInputs((current) => {
                      const next = { ...current };
                      delete next[key];
                      return next;
                    })
                  }
                />
              </div>
            </label>
          ))}
        </div>
      </div>

      <div className="grid gap-4 border-t border-line-200 pt-5 sm:grid-cols-2">
        <label className="block">
          <span className="label">حجم الخط الأساسي — {draft.fontSize}px</span>
          <input type="range" min={13} max={20} step={1} className="w-full accent-link-600" value={draft.fontSize} onChange={(event) => patch({ fontSize: Number(event.target.value) })} />
        </label>
        <label className="block">
          <span className="label">تباعد الأسطر — {draft.lineHeight}</span>
          <input type="range" min={1.2} max={2} step={0.1} className="w-full accent-link-600" value={draft.lineHeight} onChange={(event) => patch({ lineHeight: Number(event.target.value) })} />
        </label>
        <label className="block">
          <span className="label">استدارة الحواف — {draft.radius}px</span>
          <input type="range" min={0} max={16} step={1} className="w-full accent-link-600" value={draft.radius} onChange={(event) => patch({ radius: Number(event.target.value) })} />
        </label>
        <div>
          <p className="label">كثافة العناصر</p>
          <div className="flex rounded-sm bg-ink-100 p-1">
            {DENSITIES.map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => patch({ density: item.value })}
                className={`flex-1 px-3 py-1.5 text-xs font-bold transition ${
                  draft.density === item.value ? "bg-ink-900 text-paper-50" : "text-ink-500 hover:text-ink-800"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="border-t border-line-200 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="label">إظهار / إخفاء عناصر القائمة</p>
            <p className="text-[11px] text-ink-500">صفحة الإعدادات محمية ولا يمكن إخفاؤها.</p>
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn-soft !px-3 !py-1.5 !text-xs" onClick={() => patch({ navHidden: [] })}>
              إظهار الكل
            </button>
            <button
              type="button"
              className="btn-soft !px-3 !py-1.5 !text-xs"
              onClick={() => patch({
                navHidden: NAV_GROUPS.flatMap((group) => group.links.map((link) => link.href))
                  .filter((href) => !PROTECTED_NAV_HREFS.includes(href)),
              })}
            >
              إخفاء الكل عدا الإعدادات
            </button>
          </div>
        </div>
        <div className="mt-3 grid gap-x-5 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-3">
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              <p className="eyebrow mb-1">{group.label}</p>
              {group.links.map((link) => {
                const protectedItem = PROTECTED_NAV_HREFS.includes(link.href);
                return (
                  <label key={link.href} className={`flex items-center gap-2 py-0.5 text-xs ${protectedItem ? "text-ink-400" : "text-ink-700"}`}>
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 accent-link-600"
                      checked={protectedItem || !draft.navHidden.includes(link.href)}
                      disabled={protectedItem}
                      onChange={() => toggleNav(link.href)}
                    />
                    {link.label}
                  </label>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      <div>
        <p className="eyebrow mb-2">معاينة مباشرة / LIVE PREVIEW</p>
        <div className="border border-line-200 bg-paper-100 p-4">
          <div className="flex items-center gap-3 bg-ink-950 px-4 py-3 text-paper-50">
            <div className="grid h-10 w-10 place-items-center border border-brass-400 font-display text-lg font-extrabold text-brass-300">
              {draft.logoText || "م"}
            </div>
            <div>
              <p className="font-display font-extrabold">{draft.appName}</p>
              <p className="micro !text-ink-400">{draft.tagline}</p>
            </div>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="card !p-3">
              <p className="eyebrow">CARD / معاينة البطاقة</p>
              <p className="mt-1 text-sm font-bold text-ink-900">إجمالي المبيعات — 1,250.50 ر.س.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className="btn-primary !py-1.5 !text-xs">زر أساسي</button>
                <button type="button" className="btn-soft !py-1.5 !text-xs">زر ثانوي</button>
              </div>
            </div>
            <div className="card !p-3">
              <p className="eyebrow">STATES / شارات الحالات</p>
              <div className="mt-2 flex flex-wrap gap-2 text-[11px] font-bold">
                <span className="bg-success-50 px-2 py-1 text-success-800 ring-1 ring-success-200">مقبول</span>
                <span className="bg-warning-50 px-2 py-1 text-warning-800 ring-1 ring-warning-200">معلّق</span>
                <span className="bg-danger-50 px-2 py-1 text-danger-800 ring-1 ring-danger-200">مرفوض</span>
                <span className="bg-link-50 px-2 py-1 text-link-800 ring-1 ring-link-200">مُرسل</span>
              </div>
              <a href="#identity-form" className="mt-2 inline-block text-xs font-bold underline">رابط تجريبي</a>
            </div>
          </div>
        </div>
      </div>

      <div>
        <p className="label">الهوية النصية والشعار</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label">اسم التطبيق</span>
            <input className="input" value={draft.appName} maxLength={60} onChange={(event) => patch({ appName: event.target.value })} />
          </label>
          <label className="block">
            <span className="label">الشعار النصي (حرف أو حرفان)</span>
            <input className="input" value={draft.logoText} maxLength={3} onChange={(event) => patch({ logoText: event.target.value })} />
          </label>
          <label className="block sm:col-span-2">
            <span className="label">الوصف أسفل الاسم</span>
            <input className="input" value={draft.tagline} maxLength={120} onChange={(event) => patch({ tagline: event.target.value })} />
          </label>
          <label className="block sm:col-span-2">
            <span className="label">مسار صورة الشعار (محلي داخل التطبيق فقط)</span>
            <input
              className="input font-mono"
              dir="ltr"
              placeholder="/brand/logo.png"
              value={draft.logoUrl}
              onChange={(event) => patch({ logoUrl: event.target.value })}
            />
          </label>
        </div>
      </div>

      <div id="identity-form" className="flex flex-wrap items-center gap-3 border-t border-line-200 pt-4">
        <button className="btn-primary" type="button" onClick={() => void save()} disabled={saving}>
          {saving ? "جارٍ الحفظ…" : "حفظ الهوية وتطبيقها"}
        </button>
        <button className="btn-soft" type="button" onClick={() => apply(parseTheme(JSON.stringify(DEFAULT_UI_THEME)))}>
          استعادة الافتراضي
        </button>
        <button className="btn-soft" type="button" onClick={exportTheme}>تصدير قالب</button>
        <button className="btn-soft" type="button" onClick={() => fileRef.current?.click()}>استيراد قالب</button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(event) => void importTheme(event.target.files?.[0])}
        />
        {message && <p className="text-sm font-bold text-success-700">{message}</p>}
        {error && <p className="text-sm font-bold text-danger-700">{error}</p>}
      </div>
    </section>
  );
}
