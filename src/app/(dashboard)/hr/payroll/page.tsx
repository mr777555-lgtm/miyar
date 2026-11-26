"use client";

import { useState } from "react";
import { HrTabs } from "@/components/hr/HrTabs";
import { formatCurrency } from "@/lib/utils";

type Line = {
  id: string; employeeNumber: string; nameAr: string; presentDays: number; leaveDays: number;
  absentDays: number; baseCents: number; allowancesCents: number; deductionsCents: number; netCents: number;
};

export default function PayrollPage() {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [lines, setLines] = useState<Line[]>([]);
  const [workdays, setWorkdays] = useState<number | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);

  async function calculate() {
    setBusy(true); setError(""); setStatus("");
    try {
      const res = await fetch("/api/hr/payroll", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ month }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "تعذّر حساب المسير");
      setLines((body.lines ?? []).map((line: Record<string, unknown>) => ({
        id: String(line.id),
        employeeNumber: String((line.employee as { employeeNumber: string }).employeeNumber),
        nameAr: String((line.employee as { nameAr: string }).nameAr),
        presentDays: Number(line.presentDays), leaveDays: Number(line.leaveDays), absentDays: Number(line.absentDays),
        baseCents: Number(line.baseCents), allowancesCents: Number(line.allowancesCents),
        deductionsCents: Number(line.deductionsCents), netCents: Number(line.netCents),
      })));
      setWorkdays(Number(body.workdays));
      setStatus(`تم حساب المسير — ${(body.lines ?? []).length} موظف`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر حساب المسير");
    } finally { setBusy(false); }
  }

  async function exportCsv() {
    setExporting(true); setError(""); setStatus("");
    try {
      const res = await fetch("/api/hr/payroll/export", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ month }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? "تعذّر تصدير المسير");
      }
      const url = URL.createObjectURL(await res.blob());
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `miyar-payroll-${month}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
      setStatus("تم تصدير ملف CSV — لم يُنشأ أي قيد محاسبي");
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر تصدير المسير");
    } finally { setExporting(false); }
  }

  const totalCents = lines.reduce((sum, line) => sum + line.netCents, 0);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">الموارد البشرية — مسير الرواتب</h1>
      <HrTabs />
      <div className="card flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm">
          الشهر
          <input className="input w-40" type="month" dir="ltr" value={month} onChange={(e) => { setMonth(e.target.value); setLines([]); setWorkdays(null); }} required />
        </label>
        <button type="button" className="btn-primary" onClick={() => void calculate()} disabled={busy}>
          {busy ? "جارٍ الحساب..." : "حساب المسير"}
        </button>
        <button type="button" className="btn-soft" onClick={() => void exportCsv()} disabled={exporting || lines.length === 0}>
          {exporting ? "جارٍ التصدير..." : "تصدير CSV"}
        </button>
        {workdays !== null && <span className="text-xs text-slate-500"><span dir="ltr">{workdays}</span> يوم عمل</span>}
        {error && <p className="w-full text-sm text-red-600">{error}</p>}
        {status && <p className="w-full text-sm text-brand-700">{status}</p>}
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b text-right text-slate-500">
            <tr><th className="p-2">رقم الموظف</th><th className="p-2">الموظف</th><th className="p-2">حضور</th><th className="p-2">إجازة</th><th className="p-2">غياب</th><th className="p-2">الأساسي</th><th className="p-2">بدلات</th><th className="p-2">خصومات</th><th className="p-2">الصافي</th></tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.id} className="border-b last:border-0">
                <td className="p-2 font-mono" dir="ltr">{line.employeeNumber}</td>
                <td className="p-2 font-medium">{line.nameAr}</td>
                <td className="p-2 font-mono" dir="ltr">{line.presentDays}</td>
                <td className="p-2 font-mono" dir="ltr">{line.leaveDays}</td>
                <td className="p-2 font-mono" dir="ltr">{line.absentDays}</td>
                <td className="p-2" dir="ltr">{formatCurrency(line.baseCents / 100)}</td>
                <td className="p-2" dir="ltr">{formatCurrency(line.allowancesCents / 100)}</td>
                <td className="p-2" dir="ltr">{formatCurrency(line.deductionsCents / 100)}</td>
                <td className="p-2 font-bold" dir="ltr">{formatCurrency(line.netCents / 100)}</td>
              </tr>
            ))}
          </tbody>
          {lines.length > 0 && (
            <tfoot className="border-t font-bold">
              <tr><td className="p-2" colSpan={8}>الإجمالي</td><td className="p-2" dir="ltr">{formatCurrency(totalCents / 100)}</td></tr>
            </tfoot>
          )}
        </table>
        {lines.length === 0 && <p className="p-4 text-sm text-slate-500">احسب مسير الشهر لعرض السطور.</p>}
      </div>
      <p className="text-xs text-slate-500">
        المسير يُحسب من سجل الحضور والإجازات المعتمدة فقط. التصدير ملف CSV للمراجعة؛ لا يُنشئ قيداً محاسبياً تلقائياً، ويبقى اعتماد الصرف بقرار المحاسب.
      </p>
    </div>
  );
}
