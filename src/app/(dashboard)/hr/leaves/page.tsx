"use client";

import { useCallback, useEffect, useState } from "react";
import { HrTabs } from "@/components/hr/HrTabs";

type EmployeeOption = { id: string; employeeNumber: string; nameAr: string };
type Leave = {
  id: string; type: string; startDate: string; endDate: string; days: number;
  status: string; reason: string | null;
  employee: { nameAr: string; employeeNumber: string };
};

const TYPE: Record<string, string> = { ANNUAL: "سنوية", SICK: "مرضية", UNPAID: "بدون راتب", OTHER: "أخرى" };
const STATUS: Record<string, string> = { PENDING: "قيد الاعتماد", APPROVED: "معتمدة", REJECTED: "مرفوضة" };
const empty = {
  employeeId: "", type: "ANNUAL", startDate: new Date().toISOString().slice(0, 10),
  endDate: new Date().toISOString().slice(0, 10), reason: "",
};

export default function LeavesPage() {
  const [leaves, setLeaves] = useState<Leave[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [form, setForm] = useState(empty);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [list, people] = await Promise.all([
      fetch("/api/hr/leaves").then((r) => r.json()).catch(() => ({})),
      fetch("/api/hr/employees").then((r) => r.json()).catch(() => ({})),
    ]);
    setLeaves(list.leaves ?? []);
    setEmployees(people.employees ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError(""); setMessage("");
    try {
      const res = await fetch("/api/hr/leaves", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(form),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "تعذّر حفظ الإجازة");
      setForm(empty); setMessage(`تم تسجيل الإجازة — ${body.leave.days} يوم عمل`); await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر حفظ الإجازة");
    } finally { setBusy(false); }
  }

  async function decide(id: string, status: string) {
    setError(""); setMessage("");
    const res = await fetch(`/api/hr/leaves/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) { setError((await res.json()).error ?? "تعذّر اعتماد الإجازة"); return; }
    setMessage("تم تحديث قرار الإجازة — المعتمدة فقط تُحتسب في المسير"); await load();
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">الموارد البشرية — الإجازات</h1>
      <HrTabs />
      <form onSubmit={create} className="card grid gap-3 sm:grid-cols-4">
        <select className="input" value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value })} required>
          <option value="">اختر الموظف</option>
          {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.nameAr} — {employee.employeeNumber}</option>)}
        </select>
        <select className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
          <option value="ANNUAL">سنوية</option><option value="SICK">مرضية</option>
          <option value="UNPAID">بدون راتب</option><option value="OTHER">أخرى</option>
        </select>
        <input className="input" type="date" dir="ltr" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} required />
        <input className="input" type="date" dir="ltr" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} required />
        <input className="input" placeholder="السبب (اختياري)" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
        <button className="btn-primary" disabled={busy}>{busy ? "جارٍ الحفظ..." : "تسجيل إجازة"}</button>
        {error && <p className="text-sm text-red-600 sm:col-span-4">{error}</p>}
        {message && <p className="text-sm text-brand-700 sm:col-span-4">{message}</p>}
      </form>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b text-right text-slate-500">
            <tr><th className="p-2">الموظف</th><th className="p-2">النوع</th><th className="p-2">المدة</th><th className="p-2">الأيام</th><th className="p-2">الحالة</th><th className="p-2">إجراء</th></tr>
          </thead>
          <tbody>
            {leaves.map((leave) => (
              <tr key={leave.id} className="border-b last:border-0">
                <td className="p-2 font-medium">{leave.employee.nameAr}</td>
                <td className="p-2">{TYPE[leave.type] ?? leave.type}</td>
                <td className="p-2 font-mono" dir="ltr">{leave.startDate.slice(0, 10)} — {leave.endDate.slice(0, 10)}</td>
                <td className="p-2 font-mono" dir="ltr">{leave.days}</td>
                <td className="p-2">{STATUS[leave.status] ?? leave.status}</td>
                <td className="p-2">
                  {leave.status === "PENDING" && (
                    <div className="flex gap-1">
                      <button type="button" className="btn-soft !py-1 !text-[11px]" onClick={() => void decide(leave.id, "APPROVED")}>اعتماد</button>
                      <button type="button" className="btn-soft !py-1 !text-[11px]" onClick={() => void decide(leave.id, "REJECTED")}>رفض</button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {leaves.length === 0 && <p className="p-4 text-sm text-slate-500">لا توجد إجازات بعد.</p>}
      </div>
    </div>
  );
}
