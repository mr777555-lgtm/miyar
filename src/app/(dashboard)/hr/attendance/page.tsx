"use client";

import { useEffect, useState } from "react";
import { HrTabs } from "@/components/hr/HrTabs";

type EmployeeOption = { id: string; employeeNumber: string; nameAr: string };
type RecordRow = {
  id: string; date: string; status: string; minutes: number; notes: string | null;
  employee: { nameAr: string; employeeNumber: string };
};

const STATUS: Record<string, string> = { PRESENT: "حاضر", ABSENT: "غائب", LATE: "متأخر", LEAVE: "إجازة" };
const thisMonth = new Date().toISOString().slice(0, 7);
const empty = { employeeId: "", date: new Date().toISOString().slice(0, 10), status: "PRESENT", minutes: "480", notes: "" };

export default function AttendancePage() {
  const [month, setMonth] = useState(thisMonth);
  const [records, setRecords] = useState<RecordRow[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [form, setForm] = useState(empty);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      const people = await fetch("/api/hr/employees").then((r) => r.json()).catch(() => ({}));
      if (active) setEmployees(people.employees ?? []);
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const res = await fetch(`/api/hr/attendance?month=${encodeURIComponent(month)}`).catch(() => null);
      const body = res ? await res.json().catch(() => ({})) : {};
      if (active) setRecords(body.records ?? []);
    })();
    return () => { active = false; };
  }, [month]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError(""); setMessage("");
    try {
      const res = await fetch("/api/hr/attendance", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...form, minutes: Number(form.minutes) }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "تعذّر حفظ الحضور");
      setMessage("تم حفظ اليوم — إعادة التسجيل لنفس اليوم تُحدّثه");
      setMonth(form.date.slice(0, 7));
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر حفظ الحضور");
    } finally { setBusy(false); }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">الموارد البشرية — الحضور والانصراف</h1>
      <HrTabs />
      <form onSubmit={save} className="card grid gap-3 sm:grid-cols-4">
        <select className="input" value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value })} required>
          <option value="">اختر الموظف</option>
          {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.nameAr} — {employee.employeeNumber}</option>)}
        </select>
        <input className="input" type="date" dir="ltr" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} required />
        <select className="input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
          <option value="PRESENT">حاضر</option><option value="LATE">متأخر</option>
          <option value="LEAVE">إجازة</option><option value="ABSENT">غائب</option>
        </select>
        <input className="input" type="number" dir="ltr" min="0" max="1440" placeholder="الدقائق" value={form.minutes} onChange={(e) => setForm({ ...form, minutes: e.target.value })} />
        <input className="input" placeholder="ملاحظة (اختياري)" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        <button className="btn-primary" disabled={busy}>{busy ? "جارٍ الحفظ..." : "حفظ اليوم"}</button>
        {error && <p className="text-sm text-red-600 sm:col-span-4">{error}</p>}
        {message && <p className="text-sm text-brand-700 sm:col-span-4">{message}</p>}
      </form>
      <div className="card space-y-3">
        <label className="flex items-center gap-2 text-sm">
          الشهر
          <input className="input w-40" type="month" dir="ltr" value={month} onChange={(e) => setMonth(e.target.value)} required />
        </label>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b text-right text-slate-500">
              <tr><th className="p-2">التاريخ</th><th className="p-2">الموظف</th><th className="p-2">الحالة</th><th className="p-2">الدقائق</th><th className="p-2">ملاحظة</th></tr>
            </thead>
            <tbody>
              {records.map((record) => (
                <tr key={record.id} className="border-b last:border-0">
                  <td className="p-2 font-mono" dir="ltr">{record.date.slice(0, 10)}</td>
                  <td className="p-2 font-medium">{record.employee.nameAr}<span className="font-mono text-xs text-slate-500" dir="ltr"> {record.employee.employeeNumber}</span></td>
                  <td className="p-2">{STATUS[record.status] ?? record.status}</td>
                  <td className="p-2 font-mono" dir="ltr">{record.minutes}</td>
                  <td className="p-2">{record.notes ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {records.length === 0 && <p className="p-4 text-sm text-slate-500">لا توجد سجلات لهذا الشهر.</p>}
        </div>
      </div>
    </div>
  );
}
