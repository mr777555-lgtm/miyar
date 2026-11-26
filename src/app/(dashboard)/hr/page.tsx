"use client";

import { useCallback, useEffect, useState } from "react";
import { HrTabs } from "@/components/hr/HrTabs";
import { formatCurrency } from "@/lib/utils";

type Employee = {
  id: string; employeeNumber: string; nameAr: string; jobTitle: string;
  department: string | null; phone: string | null; hireDate: string;
  status: string; salaryCents: number;
  branch: { nameAr: string | null; name: string; code: string } | null;
};

const STATUS: Record<string, string> = {
  ACTIVE: "على رأس العمل", INACTIVE: "موقوف", TERMINATED: "انتهت خدمته",
};
const empty = {
  employeeNumber: "", nameAr: "", jobTitle: "", department: "", phone: "",
  hireDate: new Date().toISOString().slice(0, 10), salaryCents: "", branchId: "",
};

export default function EmployeesPage() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [branches, setBranches] = useState<Array<{ id: string; nameAr: string | null; name: string; code: string }>>([]);
  const [form, setForm] = useState(empty);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [list, branchList] = await Promise.all([
      fetch("/api/hr/employees").then((r) => r.json()).catch(() => ({})),
      fetch("/api/branches").then((r) => r.json()).catch(() => ({})),
    ]);
    setEmployees(list.employees ?? []);
    setBranches(branchList.branches ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError(""); setMessage("");
    try {
      const res = await fetch("/api/hr/employees", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...form, salaryCents: Math.round(Number(form.salaryCents) * 100), branchId: form.branchId || null }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "تعذّر حفظ الموظف");
      setForm(empty);
      setMessage("تمت إضافة الموظف");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر حفظ الموظف");
    } finally {
      setBusy(false);
    }
  }

  async function deactivate(id: string) {
    setError(""); setMessage("");
    const res = await fetch(`/api/hr/employees/${id}`, { method: "DELETE" });
    if (!res.ok) {
      setError((await res.json()).error ?? "تعذّر إيقاف الموظف");
      return;
    }
    setMessage("تم إيقاف الموظف — لا تُحذف بياناته");
    await load();
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">الموارد البشرية — الموظفون</h1>
      <HrTabs />
      <form onSubmit={create} className="card grid gap-3 sm:grid-cols-4">
        <input className="input" placeholder="رقم الموظف" value={form.employeeNumber} onChange={(e) => setForm({ ...form, employeeNumber: e.target.value })} required />
        <input className="input" placeholder="الاسم" value={form.nameAr} onChange={(e) => setForm({ ...form, nameAr: e.target.value })} required />
        <input className="input" placeholder="المسمى الوظيفي" value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} required />
        <input className="input" placeholder="القسم" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} />
        <input className="input" placeholder="الجوال" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        <input className="input" type="date" dir="ltr" value={form.hireDate} onChange={(e) => setForm({ ...form, hireDate: e.target.value })} required />
        <input className="input" type="number" dir="ltr" min="0" step="0.01" placeholder="الراتب (ر.س.)" value={form.salaryCents} onChange={(e) => setForm({ ...form, salaryCents: e.target.value })} required />
        <select className="input" value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })}>
          <option value="">كل الفروع</option>
          {branches.map((b) => <option key={b.id} value={b.id}>{b.nameAr ?? b.name} — {b.code}</option>)}
        </select>
        <button className="btn-primary" disabled={busy}>{busy ? "جارٍ الحفظ..." : "إضافة موظف"}</button>
        {error && <p className="text-sm text-red-600 sm:col-span-4">{error}</p>}
        {message && <p className="text-sm text-brand-700 sm:col-span-4">{message}</p>}
      </form>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b text-right text-slate-500">
            <tr><th className="p-2">الرقم</th><th className="p-2">الموظف</th><th className="p-2">الوظيفة</th><th className="p-2">الفرع</th><th className="p-2">التعيين</th><th className="p-2">الراتب</th><th className="p-2">الحالة</th><th className="p-2">إجراء</th></tr>
          </thead>
          <tbody>
            {employees.map((employee) => (
              <tr key={employee.id} className="border-b last:border-0">
                <td className="p-2 font-mono" dir="ltr">{employee.employeeNumber}</td>
                <td className="p-2 font-medium">{employee.nameAr}</td>
                <td className="p-2">{employee.jobTitle}{employee.department ? ` — ${employee.department}` : ""}</td>
                <td className="p-2">{employee.branch?.nameAr ?? employee.branch?.name ?? "—"}</td>
                <td className="p-2 font-mono" dir="ltr">{employee.hireDate.slice(0, 10)}</td>
                <td className="p-2" dir="ltr">{formatCurrency(employee.salaryCents / 100)}</td>
                <td className="p-2">{STATUS[employee.status] ?? employee.status}</td>
                <td className="p-2">
                  {employee.status === "ACTIVE" && (
                    <button type="button" className="btn-soft !py-1 !text-[11px]" onClick={() => void deactivate(employee.id)}>إيقاف</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {employees.length === 0 && <p className="p-4 text-sm text-slate-500">لا يوجد موظفون بعد.</p>}
      </div>
    </div>
  );
}
