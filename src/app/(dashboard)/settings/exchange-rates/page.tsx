"use client";

import { useEffect, useState } from "react";
import { EmptyState } from "@/components/ui/Primitives";
import { formatDateAr } from "@/lib/utils";

type ExchangeRate = {
  id: string;
  currency: string;
  rateToSar: string | number;
  effectiveDate: string;
  source: string;
  note: string | null;
  isActive: boolean;
  createdAt: string;
};

function today() {
  return new Date().toISOString().slice(0, 10);
}

export default function ExchangeRatesPage() {
  const [rates, setRates] = useState<ExchangeRate[]>([]);
  const [currency, setCurrency] = useState("");
  const [rateToSar, setRateToSar] = useState("");
  const [effectiveDate, setEffectiveDate] = useState(today());
  const [source, setSource] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    setError("");
    try {
      const response = await fetch("/api/exchange-rates");
      const data = await response.json();
      if (!response.ok) return setError(data.error ?? "تعذّر تحميل الأسعار");
      setRates(data.rates ?? []);
    } catch {
      setError("تعذّر الاتصال بالخادم");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/exchange-rates", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          currency,
          rateToSar: Number(rateToSar),
          effectiveDate,
          source,
          note: note || null,
          idempotencyKey: `fx-${crypto.randomUUID()}`,
        }),
      });
      const data = await response.json();
      if (!response.ok) return setError(data.error ?? "تعذّر تثبيت السعر");
      setCurrency(""); setRateToSar(""); setSource(""); setNote("");
      await load();
    } catch {
      setError("تعذّر الاتصال بالخادم");
    } finally {
      setBusy(false);
    }
  }

  async function deactivate(id: string) {
    setError("");
    try {
      const response = await fetch("/api/exchange-rates", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, idempotencyKey: `fx-off-${crypto.randomUUID()}` }),
      });
      const data = await response.json();
      if (!response.ok) return setError(data.error ?? "تعذّر إيقاف السعر");
      await load();
    } catch {
      setError("تعذّر الاتصال بالخادم");
    }
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl font-bold text-ink-900">أسعار الصرف المُثبَّتة</h1>
        <p className="mt-1 text-sm text-ink-500">
          تُدخَل الأسعار يدوياً بمصدر وتاريخ نفاذ. لا توجد أسعار تلقائية أو تحويل بمجرد تغيير حقل العملة.
          عملة الأساس SAR معاملها 1 دائماً ولا تُضاف لها أسعار.
        </p>
      </header>

      <form onSubmit={save} className="grid gap-4 border border-ink-900/15 bg-paper-50 p-4 md:grid-cols-3">
        <div>
          <label className="label">العملة (3 أحرف)</label>
          <input className="input" value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} placeholder="USD" maxLength={3} required />
        </div>
        <div>
          <label className="label">ريال لكل وحدة</label>
          <input className="input" type="number" min="0.000001" max="1000000" step="0.000001" dir="ltr" value={rateToSar} onChange={(e) => setRateToSar(e.target.value)} placeholder="3.750000" required />
        </div>
        <div>
          <label className="label">تاريخ النفاذ</label>
          <input className="input" type="date" value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} required />
        </div>
        <div>
          <label className="label">مصدر التثبيت *</label>
          <input className="input" value={source} onChange={(e) => setSource(e.target.value)} placeholder="قرار إدارة بتاريخ ..." maxLength={120} required />
        </div>
        <div className="md:col-span-2">
          <label className="label">ملاحظة</label>
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        </div>
        <div className="flex items-end">
          <button className="btn-primary w-full" disabled={busy}>{busy ? "جارٍ الحفظ…" : "تثبيت السعر"}</button>
        </div>
      </form>

      {error && <p className="border-r-2 border-danger-500 bg-danger-50 px-3 py-2 text-sm font-bold text-danger-700">{error}</p>}

      {rates.length === 0 ? (
        <EmptyState title="لا توجد أسعار مُثبَّتة" hint="أضف سعراً صريحاً قبل استخدام أي عملة غير الريال." />
      ) : (
        <div className="overflow-x-auto border border-ink-900/15 bg-paper-50">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-ink-900 text-[11px] text-paper-50">
              <tr>
                <th className="p-2 text-right">العملة</th>
                <th className="p-2 text-right">المعامل مقابل SAR</th>
                <th className="p-2 text-right">تاريخ النفاذ</th>
                <th className="p-2 text-right">المصدر</th>
                <th className="p-2 text-right">الحالة</th>
                <th className="p-2 text-center">إجراء</th>
              </tr>
            </thead>
            <tbody>
              {rates.map((row) => (
                <tr key={row.id} className="border-t border-ink-900/10 odd:bg-paper-100/40">
                  <td className="p-2 font-mono" dir="ltr">{row.currency}</td>
                  <td className="p-2 font-mono" dir="ltr">{Number(row.rateToSar).toLocaleString("ar-SA-u-nu-latn", { maximumFractionDigits: 6 })}</td>
                  <td className="p-2">{formatDateAr(row.effectiveDate)}</td>
                  <td className="p-2">{row.source}</td>
                  <td className="p-2">{row.isActive ? "ساري" : "موقوف"}</td>
                  <td className="p-2 text-center">
                    {row.isActive && (
                      <button type="button" className="text-xs text-danger-700 underline" onClick={() => void deactivate(row.id)}>
                        إيقاف
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
