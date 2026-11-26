"use client";

import { useCallback, useEffect, useState } from "react";
import { HrTabs } from "@/components/hr/HrTabs";
import { formatCurrency } from "@/lib/utils";

type EmployeeOption = { id: string; employeeNumber: string; nameAr: string };
type Contract = {
  id: string; contractType: string; position: string; startDate: string; endDate: string | null;
  salaryCents: number; status: string;
  employee: { nameAr: string; employeeNumber: string };
};

const STATUS: Record<string, string> = { ACTIVE: "ساري", EXPIRED: "منتهي", TERMINATED: "مُنهٍ" };
const TYPE: Record<string, string> = { INDEFINITE: "غير محدد المدة", FIXED_TERM: "محدد المدة" };
const empty = { employeeId: "", contractType: "INDEFINITE", position: "", startDate: new Date().toISOString().slice(0, 10), endDate: "", salaryCents: "" };

export default function ContractsPage() {
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [form, setForm] = useState(empty);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [list, people] = await Promise.all([
      fetch("/api/hr/contracts").then((r) => r.json()).catch(() => ({})),
      fetch("/api/hr/employees").then((r) => r.json()).catch(() => ({})),
    ]);
    setContracts(list.contracts ?? []);
    setEmployees(people.employees ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError(""); setMessage("");
    try {
      const res = await fetch("/api/hr/contracts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...form,
          endDate: form.endDate || null,
          salaryCents: Math.round(Number(form.salaryCents) * 100),
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "تعذّر حفظ العقد");
      setForm(empty); setMessage("تمت إضافة العقد"); await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر حفظ العقد");
    } finally { setBusy(false); }
  }

  async function changeStatus(id: string, status: string) {
    setError(""); setMessage("");
    const res = await fetch(`/api/hr/contracts/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) { setError((await res.json()).error ?? "تعذّر تغيير حالة العقد"); return; }
    setMessage("تم تحديث حالة العقد"); await load();
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">الموارد البشرية — العقود</h1>
      <HrTabs />
      <form onSubmit={create} className="card grid gap-3 sm:grid-cols-4">
        <select className="input" value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value })} required>
          <option value="">اختر الموظف</option>
          {employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.nameAr} — {employee.employeeNumber}</option>)}
        </select>
        <select className="input" value={form.contractType} onChange={(e) => setForm({ ...form, contractType: e.target.value })}>
          <option value="INDEFINITE">غير محدد المدة</option>
          <option value="FIXED_TERM">محدد المدة</option>
        </select>
        <input className="input" placeholder="المسمى في العقد" value={form.position} onChange={(e) => setForm({ ...form, position: e.target.value })} required />
        <input className="input" type="number" dir="ltr" min="0" step="0.01" placeholder="الراتب (ر.س.)" value={form.salaryCents} onChange={(e) => setForm({ ...form, salaryCents: e.target.value })} required />
        <input className="input" type="date" dir="ltr" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} required />
        <input className="input" type="date" dir="ltr" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
        <button className="btn-primary" disabled={busy}>{busy ? "جارٍ الحفظ..." : "إضافة عقد"}</button>
        {error && <p className="text-sm text-red-600 sm:col-span-4">{error}</p>}
        {message && <p className="text-sm text-brand-700 sm:col-span-4">{message}</p>}
      </form>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b text-right text-slate-500">
            <tr><th className="p-2">الموظف</th><th className="p-2">النوع</th><th className="p-2">المدة</th><th className="p-2">الراتب</th><th className="p-2">الحالة</th><th className="p-2">إجراء</th></tr>
          </thead>
          <tbody>
            {contracts.map((contract) => (
              <tr key={contract.id} className="border-b last:border-0">
                <td className="p-2 font-medium">{contract.employee.nameAr}<span className="font-mono text-xs text-slate-500" dir="ltr"> {contract.employee.employeeNumber}</span></td>
                <td className="p-2">{TYPE[contract.contractType] ?? contract.contractType}</td>
                <td className="p-2 font-mono" dir="ltr">{contract.startDate.slice(0, 10)} — {contract.endDate?.slice(0, 10) ?? "∞"}</td>
                <td className="p-2" dir="ltr">{formatCurrency(contract.salaryCents / 100)}</td>
                <td className="p-2">{STATUS[contract.status] ?? contract.status}</td>
                <td className="p-2">
                  {contract.status === "ACTIVE" && (
                    <div className="flex gap-1">
                      <button type="button" className="btn-soft !py-1 !text-[11px]" onClick={() => void changeStatus(contract.id, "EXPIRED")}>انتهاء</button>
                      <button type="button" className="btn-soft !py-1 !text-[11px]" onClick={() => void changeStatus(contract.id, "TERMINATED")}>إنهاء</button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {contracts.length === 0 && <p className="p-4 text-sm text-slate-500">لا توجد عقود بعد.</p>}
      </div>
    </div>
  );
}
