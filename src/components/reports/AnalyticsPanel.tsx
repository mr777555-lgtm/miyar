"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { defaultRange } from "@/lib/analytics";
import { formatCurrency, formatDateAr } from "@/lib/utils";

type AgingBucket = { key: string; label: string; count: number; amountCents: number };
type ForecastWeek = { label: string; from: string; to: string; amountCents: number; invoices: number };
type Analytics = {
  range: { from: string; to: string };
  aging: AgingBucket[];
  forecast: ForecastWeek[];
  comparison: { currentCents: number; previousCents: number; deltaCents: number; deltaPct: number | null };
  topCustomers: Array<{ id: string; name: string; invoices: number; amountCents: number }>;
  truncated: boolean;
};

const initial = defaultRange();

function percent(value: number | null): string {
  return value === null
    ? "—"
    : `${new Intl.NumberFormat("ar-SA-u-nu-latn", { maximumFractionDigits: 2 }).format(value)}%`;
}

/** لوحة تحليلات محلية: أعمار الذمم، توقّع الاستحقاقات، مقارنة الفترات، وأفضل العملاء. */
export function AnalyticsPanel() {
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [data, setData] = useState<Analytics | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (start: string, end: string) => {
    setBusy(true);
    setError("");
    try {
      const query = `from=${encodeURIComponent(start)}&to=${encodeURIComponent(end)}`;
      const res = await fetch(`/api/reports/analytics?${query}`, { cache: "no-store" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? "تعذّر تحميل التحليلات");
      setData(body as Analytics);
    } catch (err) {
      setError(err instanceof Error ? err.message : "خطأ غير متوقع");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => { void load(initial.from, initial.to); }, [load]);

  function apply(event: FormEvent) {
    event.preventDefault();
    void load(from, to);
  }

  const delta = data?.comparison.deltaPct ?? null;

  return (
    <section className="card space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-ink-900/10 pb-4">
        <div>
          <p className="rule-label">التحليلات الإدارية / MANAGEMENT ANALYTICS</p>
          <h2 className="mt-1 font-display text-lg font-bold text-ink-900">أعمار الذمم والتدفق والمقارنة الفترية</h2>
        </div>
        <form onSubmit={apply} className="flex flex-wrap items-end gap-2">
          <label className="block">
            <span className="rule-label">من</span>
            <input className="input font-mono" dir="ltr" type="date" value={from} onChange={(e) => setFrom(e.target.value)} required />
          </label>
          <label className="block">
            <span className="rule-label">إلى</span>
            <input className="input font-mono" dir="ltr" type="date" value={to} onChange={(e) => setTo(e.target.value)} required />
          </label>
          <button type="submit" className="btn-soft" disabled={busy}>{busy ? "جارٍ التحميل…" : "تحديث"}</button>
        </form>
      </div>

      {error && <p className="border border-danger-300 bg-danger-50 px-3 py-2 text-sm text-danger-700">{error}</p>}

      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="border border-ink-900/10 bg-paper-50 p-3">
              <p className="rule-label">مبيعات الفترة</p>
              <p className="mt-2 font-display text-lg font-bold" dir="ltr">{formatCurrency(data.comparison.currentCents / 100)}</p>
            </div>
            <div className="border border-ink-900/10 bg-paper-50 p-3">
              <p className="rule-label">الفترة السابقة</p>
              <p className="mt-2 font-display text-lg font-bold" dir="ltr">{formatCurrency(data.comparison.previousCents / 100)}</p>
            </div>
            <div className="border border-ink-900/10 bg-paper-50 p-3">
              <p className="rule-label">التغيّر</p>
              <p className="mt-2 font-display text-lg font-bold" dir="ltr">{percent(delta)}</p>
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <div className="overflow-x-auto">
              <h3 className="mb-2 font-bold">أعمار الذمم حتى {formatDateAr(`${data.range.to}T00:00:00Z`)}</h3>
              <table className="w-full text-right text-xs">
                <thead className="border-b border-ink-900/10 text-ink-500">
                  <tr><th className="p-2">الفئة</th><th className="p-2">العدد</th><th className="p-2">المستحق</th></tr>
                </thead>
                <tbody>
                  {data.aging.map((bucket) => (
                    <tr key={bucket.key} className="border-b border-ink-900/5">
                      <td className="p-2">{bucket.label}</td>
                      <td className="p-2 font-mono" dir="ltr">{bucket.count}</td>
                      <td className="p-2 font-mono" dir="ltr">{formatCurrency(bucket.amountCents / 100)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="overflow-x-auto">
              <h3 className="mb-2 font-bold">توقّع التدفق النقدي (4 أسابيع)</h3>
              <table className="w-full text-right text-xs">
                <thead className="border-b border-ink-900/10 text-ink-500">
                  <tr><th className="p-2">الفترة</th><th className="p-2">الفواتير</th><th className="p-2">المستحق</th></tr>
                </thead>
                <tbody>
                  {data.forecast.map((week) => (
                    <tr key={week.from} className="border-b border-ink-900/5">
                      <td className="p-2">
                        {week.label} <span className="text-ink-400" dir="ltr">({week.from} → {week.to})</span>
                      </td>
                      <td className="p-2 font-mono" dir="ltr">{week.invoices}</td>
                      <td className="p-2 font-mono" dir="ltr">{formatCurrency(week.amountCents / 100)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-[11px] text-ink-400">
                التوقّع مبني على تواريخ الاستحقاق المعلنة فقط، وليس تنبؤاً أو ضمان تحصيل.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <h3 className="mb-2 font-bold">أفضل العملاء في الفترة</h3>
            <table className="w-full text-right text-xs">
              <thead className="border-b border-ink-900/10 text-ink-500">
                <tr><th className="p-2">العميل</th><th className="p-2">الفواتير</th><th className="p-2">القيمة</th></tr>
              </thead>
              <tbody>
                {data.topCustomers.length === 0 && (
                  <tr><td colSpan={3} className="p-3 text-ink-400">لا توجد فواتير في هذه الفترة</td></tr>
                )}
                {data.topCustomers.map((customer) => (
                  <tr key={customer.id ?? customer.name} className="border-b border-ink-900/5">
                    <td className="p-2">{customer.name}</td>
                    <td className="p-2 font-mono" dir="ltr">{customer.invoices}</td>
                    <td className="p-2 font-mono" dir="ltr">{formatCurrency(customer.amountCents / 100)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {data.truncated && (
            <p className="text-[11px] text-brass-700">
              بلغ الاستعلام حدّ 2000 فاتورة؛ النسب محسوبة على هذه العيّنة فقط. ضيّق النافذة الزمنية لنتائج أدق.
            </p>
          )}
        </>
      )}
    </section>
  );
}
