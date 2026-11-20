"use client";

import { useEffect, useState } from "react";

type Branch = { id: string; name: string; code: string; deviceName: string | null };

export default function SettingsPage() {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [form, setForm] = useState({ branchId: "", csid: "", secret: "", otp: "" });
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/branches").then((r) => r.json()).then((d) => setBranches(d.branches ?? []));
  }, []);

  async function onboard(e: React.FormEvent) {
    e.preventDefault();
    setMessage("");
    setError("");
    const res = await fetch("/api/zatca/onboarding", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(form),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "تعذّر إتمام onboarding");
      return;
    }
    setMessage("تم حفظ شهادة المطابقة بنجاح ✅");
  }

  async function submit(invoiceId: string, clearance: boolean) {
    const res = await fetch("/api/zatca/reporting", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ invoiceId, clearance }),
    });
    const data = await res.json();
    if (res.ok) setMessage("تم الإرسال بنجاح ✅");
    else setError(data.error ?? "تعذّر الإرسال");
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">الإعدادات و ZATCA</h1>

      <form onSubmit={onboard} className="card space-y-4">
        <h2 className="font-semibold">طلب شهادة المطابقة (Compliance CSID)</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <select className="input" value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })} required>
            <option value="">اختر الفرع</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name} — {b.deviceName ?? b.code}</option>)}
          </select>
          <input className="input" placeholder="CSID" value={form.csid} onChange={(e) => setForm({ ...form, csid: e.target.value })} required />
          <input className="input" type="password" autoComplete="off" placeholder="Secret" value={form.secret} onChange={(e) => setForm({ ...form, secret: e.target.value })} required />
          <input className="input" type="password" autoComplete="one-time-code" placeholder="OTP" value={form.otp} onChange={(e) => setForm({ ...form, otp: e.target.value })} required />
        </div>
        <button className="btn-primary">طلب الشهادة</button>
        {message && <p className="text-sm text-brand-700">{message}</p>}
        {error && <p className="text-sm text-red-600">{error}</p>}
      </form>

      <div className="card">
        <h2 className="font-semibold">إرسال فاتورة إلى ZATCA</h2>
        <p className="mt-1 text-sm text-slate-500">أدخل معرّف الفاتورة لاختبار الإبلاغ أو التخليص.</p>
        <SubmitForm onSubmit={submit} />
      </div>
    </div>
  );
}

function SubmitForm({ onSubmit }: { onSubmit: (id: string, clearance: boolean) => void }) {
  const [id, setId] = useState("");
  const [clearance, setClearance] = useState(false);
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      <input className="input max-w-sm" placeholder="معرّف الفاتورة (UUID)" value={id} onChange={(e) => setId(e.target.value)} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={clearance} onChange={(e) => setClearance(e.target.checked)} />
        تخليص (B2B)
      </label>
      <button className="btn-primary" onClick={() => onSubmit(id, clearance)} disabled={!id}>إرسال</button>
    </div>
  );
}
