"use client";

import { useEffect, useState } from "react";
import { formatCurrency } from "@/lib/utils";

type Draft = {
  totalSales: number; totalSalesVat: number;
  totalPurchases: number; totalPurchasesVat: number; netVatDue: number;
};

export default function TaxPage() {
  const [from, setFrom] = useState(`${new Date().getFullYear()}-01-01`);
  const [to, setTo] = useState(`${new Date().getFullYear()}-12-31`);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [declarations, setDeclarations] = useState<Array<{ id: string; periodLabel: string; netVatDue: string; status: string }>>([]);

  async function loadList() {
    const res = await fetch("/api/accounting/tax");
    setDeclarations((await res.json()).declarations ?? []);
  }
  useEffect(() => { loadList(); }, []);

  async function calculate() {
    const res = await fetch(`/api/accounting/tax?from=${from}&to=${to}`);
    if (res.ok) setDraft(await res.json());
  }

  async function save(submit: boolean) {
    await fetch("/api/accounting/tax", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ periodLabel: from.slice(0, 4) + "-Q1", from, to, submit }),
    });
    loadList();
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">الإقرار الضريبي المبسط</h1>
      <div className="card flex flex-wrap items-end gap-3">
        <div><label className="label">من</label><input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div><label className="label">إلى</label><input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        <button className="btn-primary" onClick={calculate}>حساب المسودة</button>
      </div>

      {draft && (
        <div className="card space-y-3">
          <h2 className="font-semibold">ملخص الفترة</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-slate-50 p-4"><p className="text-sm text-slate-500">إجمالي المبيعات</p><p className="text-xl font-bold">{formatCurrency(draft.totalSales)}</p></div>
            <div className="rounded-xl bg-slate-50 p-4"><p className="text-sm text-slate-500">ضريبة المخرجات</p><p className="text-xl font-bold">{formatCurrency(draft.totalSalesVat)}</p></div>
            <div className="rounded-xl bg-slate-50 p-4"><p className="text-sm text-slate-500">المشتريات</p><p className="text-xl font-bold">{formatCurrency(draft.totalPurchases)}</p></div>
            <div className="rounded-xl bg-slate-50 p-4"><p className="text-sm text-slate-500">ضريبة المدخلات</p><p className="text-xl font-bold">{formatCurrency(draft.totalPurchasesVat)}</p></div>
          </div>
          <div className="rounded-xl bg-brand-50 p-4 text-lg font-bold text-brand-800">
            صافي الضريبة المستحقة: {formatCurrency(draft.netVatDue)}
          </div>
          <div className="flex gap-2">
            <button className="btn border" onClick={() => save(false)}>حفظ كمسودة</button>
            <button className="btn-primary" onClick={() => save(true)}>اعتماد الإقرار</button>
          </div>
        </div>
      )}

      <div className="card overflow-x-auto">
        <h2 className="mb-3 font-semibold">الإقرارات السابقة</h2>
        <table className="w-full text-sm">
          <thead className="border-b text-right text-slate-500"><tr><th className="p-2">الفترة</th><th className="p-2">صافي المستحق</th><th className="p-2">الحالة</th></tr></thead>
          <tbody>
            {declarations.map((d) => (
              <tr key={d.id} className="border-b last:border-0">
                <td className="p-2">{d.periodLabel}</td>
                <td className="p-2">{formatCurrency(Number(d.netVatDue))}</td>
                <td className="p-2">{d.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
