"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ThemeSettings } from "@/components/settings/ThemeSettings";

type Branch = { id: string; name: string; code: string; deviceName: string | null };
type Company = {
  id: string;
  name: string;
  nameAr: string | null;
  vatNumber: string;
  crNumber: string | null;
  address: string;
  city: string | null;
  region: string | null;
  country: string;
  zatcaEnvironment: string;
  vatRegistrationDate: string | null;
};

export default function SettingsPage() {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [company, setCompany] = useState<Company | null>(null);
  const [form, setForm] = useState({ branchId: "", csid: "", secret: "", otp: "" });
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/branches").then((r) => r.json()).then((d) => setBranches(d.branches ?? []));
    fetch("/api/tenants").then((r) => r.json()).then((d) => {
      const tenants: Company[] = d.tenants ?? [];
      setCompany(tenants.find((t) => t.id === d.activeTenantId) ?? tenants[0] ?? null);
    }).catch(() => setCompany(null));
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

      <ThemeSettings />

      <section className="card">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold">بيانات الشركة النشطة</h2>
          <Link href="/companies" className="text-xs font-bold text-brand-700 hover:underline">إدارة الشركات ←</Link>
        </div>
        {company ? (
          <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div><dt className="text-[11px] font-bold text-slate-400">الاسم</dt><dd className="font-bold">{company.nameAr ?? company.name}</dd></div>
            <div><dt className="text-[11px] font-bold text-slate-400">الرقم الضريبي</dt><dd className="font-mono text-xs" dir="ltr">{company.vatNumber}</dd></div>
            <div><dt className="text-[11px] font-bold text-slate-400">السجل التجاري</dt><dd className="font-mono text-xs" dir="ltr">{company.crNumber ?? "—"}</dd></div>
            <div className="sm:col-span-2"><dt className="text-[11px] font-bold text-slate-400">العنوان المسجّل</dt><dd className="text-sm">{company.address}</dd></div>
            <div><dt className="text-[11px] font-bold text-slate-400">المدينة / المنطقة</dt><dd className="text-sm">{[company.city, company.region].filter(Boolean).join("، ") || "—"}</dd></div>
            <div><dt className="text-[11px] font-bold text-slate-400">بيئة ZATCA</dt><dd className="font-mono text-xs" dir="ltr">{company.zatcaEnvironment}</dd></div>
            <div><dt className="text-[11px] font-bold text-slate-400">تاريخ التسجيل</dt><dd className="font-mono text-xs" dir="ltr">{company.vatRegistrationDate ? String(company.vatRegistrationDate).slice(0, 10) : "—"}</dd></div>
          </dl>
        ) : (
          <p className="mt-2 text-sm text-slate-500">لا توجد بيانات شركة — أضف شركة من صفحة إدارة الشركات.</p>
        )}
        <p className="mt-3 border-t border-ink-900/10 pt-3 text-xs text-slate-500">
          هذه البيانات هي التي تُستخدم في رأس الفاتورة ورمز QR عند الإصدار. لتوليد CSR من بيانات الشركة، استخدم صفحة «الشركات والتسجيل».
        </p>
      </section>

      <form onSubmit={onboard} className="card space-y-4">
        <h2 className="font-semibold">طلب شهادة المطابقة (Compliance CSID)</h2>
        <p className="text-xs text-slate-500">يمكنك توليد الـ CSR من بيانات الشركة والفرع في صفحة «الشركات والتسجيل» قبل إتمام الـ onboarding يدوياً.</p>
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
