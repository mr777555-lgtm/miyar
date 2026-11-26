"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";

type Tenant = {
  id: string;
  name: string;
  nameAr: string | null;
  vatNumber: string;
  crNumber: string | null;
  address: string;
  city: string | null;
  region: string | null;
  country: string;
  phone: string | null;
  email: string | null;
  currency: string;
  vatRate: string | number;
  status: string;
  zatcaEnvironment: string;
  vatRegistrationDate: string | null;
  subscription: { status: string; expiresAt: string | null; plan: string } | null;
};

type Branch = { id: string; name: string; code: string; deviceName: string | null };

type CsrResult = {
  csrPem: string;
  publicKeyPem: string;
  keyStored?: boolean;
  subject: Record<string, string>;
  fields: Array<{ key: string; oid: string; value: string }>;
  curve: string;
  environment: string;
  certificateTemplateName: string;
  warnings: string[];
};

const emptyForm = {
  id: "",
  name: "",
  nameAr: "",
  vatNumber: "",
  crNumber: "",
  address: "",
  city: "",
  region: "",
  country: "SA",
  phone: "",
  email: "",
  currency: "SAR",
  vatRate: "0.15",
  zatcaEnvironment: "sandbox",
  vatRegistrationDate: "",
  status: "TRIAL",
};

const statusLabel: Record<string, string> = {
  TRIAL: "تجريبية",
  ACTIVE: "نشطة",
  SUSPENDED: "موقوفة",
};

function isSubscriptionUsable(tenant: Tenant): boolean {
  const sub = tenant.subscription;
  if (!sub || sub.status !== "ACTIVE") return false;
  if (sub.expiresAt && new Date(sub.expiresAt).getTime() <= Date.now()) return false;
  return true;
}

function download(filename: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "application/x-pem-file" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export default function CompaniesPage() {
  const router = useRouter();
  const { data: session, update } = useSession();
  // المتحكم الوحيد هو الذي يدير الشركات والتفعيل والصلاحيات
  const isAdmin = Boolean(session?.user?.isPlatformAdmin);

  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [activeTenantId, setActiveTenantId] = useState("");
  const [branches, setBranches] = useState<Branch[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [branchId, setBranchId] = useState("");
  const [curve, setCurve] = useState("secp256k1");
  const [csr, setCsr] = useState<CsrResult | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/tenants");
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "تعذّر تحميل الشركات");
      return;
    }
    setTenants(data.tenants ?? []);
    setActiveTenantId(data.activeTenantId ?? "");
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!activeTenantId) return;
    fetch("/api/branches")
      .then((r) => r.json())
      .then((d) => setBranches(d.branches ?? []))
      .catch(() => setBranches([]));
  }, [activeTenantId]);

  async function switchTo(id: string) {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const res = await fetch("/api/tenants", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tenantId: id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "تعذّر تبديل الشركة");
      await update({ activeTenantId: id });
      await load();
      setCsr(null);
      setMessage("تم تبديل الشركة النشطة ✅");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر تبديل الشركة");
    } finally {
      setBusy(false);
    }
  }

  function edit(tenant: Tenant) {
    setForm({
      id: tenant.id,
      name: tenant.name,
      nameAr: tenant.nameAr ?? "",
      vatNumber: tenant.vatNumber,
      crNumber: tenant.crNumber ?? "",
      address: tenant.address,
      city: tenant.city ?? "",
      region: tenant.region ?? "",
      country: tenant.country,
      phone: tenant.phone ?? "",
      email: tenant.email ?? "",
      currency: tenant.currency,
      vatRate: String(tenant.vatRate),
      zatcaEnvironment: tenant.zatcaEnvironment,
      vatRegistrationDate: tenant.vatRegistrationDate
        ? String(tenant.vatRegistrationDate).slice(0, 10)
        : "",
      status: tenant.status,
    });
    setMessage("");
    setError("");
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const payload = {
        ...form,
        id: undefined,
        vatRate: Number(form.vatRate),
        nameAr: form.nameAr || undefined,
        crNumber: form.crNumber || undefined,
        city: form.city || undefined,
        region: form.region || undefined,
        phone: form.phone || undefined,
        email: form.email || undefined,
        vatRegistrationDate: form.vatRegistrationDate || undefined,
      };
      const res = await fetch("/api/tenants", {
        method: form.id ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(form.id ? { ...payload, id: form.id } : payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "تعذّر حفظ الشركة");
      setForm(emptyForm);
      await load();
      setMessage(form.id ? "تم تعديل بيانات الشركة ✅" : "تمت إضافة الشركة ✅");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر حفظ الشركة");
    } finally {
      setBusy(false);
    }
  }

  async function generateCsr() {
    setBusy(true);
    setMessage("");
    setError("");
    setCsr(null);
    try {
      const res = await fetch("/api/tenants/csr", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ branchId: branchId || undefined, curve }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "تعذّر توليد CSR");
      setCsr(data as CsrResult);
      setMessage("تم توليد CSR من بيانات الشركة ✅");
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر توليد CSR");
    } finally {
      setBusy(false);
    }
  }

  const active = tenants.find((t) => t.id === activeTenantId) ?? null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">الشركات والتسجيل الضريبي</h1>
        <p className="mt-1 text-sm text-slate-500">
          لكل شركة رقم ضريبي وسجل تجاري مستقل. الفروع تتشارك الرقم الضريبي، ولكل جهاز شهادة CSID خاصة به.
        </p>
      </div>

      {message && <p className="rounded border border-brand-300 bg-brand-50 p-3 text-sm text-brand-800">{message}</p>}
      {error && <p className="rounded border border-rose-300 bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

      <section className="card">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold">الشركات المسجّلة</h2>
          <span className="font-mono text-[10px] text-slate-400">{tenants.length} COMPANIES</span>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {tenants.map((tenant) => {
            const isActive = tenant.id === activeTenantId;
            return (
              <article
                key={tenant.id}
                className={`border p-4 ${isActive ? "border-brand-500 bg-brand-50/60" : "border-slate-200 bg-white"}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-display text-lg font-extrabold">{tenant.nameAr ?? tenant.name}</h3>
                    <p className="text-xs text-slate-500" dir="ltr">{tenant.name}</p>
                  </div>
                  {isActive && <span className="shrink-0 border border-brand-500 px-2 py-0.5 text-[10px] font-bold text-brand-700">النشطة</span>}
                </div>
                <dl className="mt-3 space-y-1 font-mono text-[11px] text-slate-600">
                  <div className="flex justify-between gap-2"><dt>VAT</dt><dd dir="ltr">{tenant.vatNumber}</dd></div>
                  <div className="flex justify-between gap-2"><dt>CR</dt><dd dir="ltr">{tenant.crNumber ?? "—"}</dd></div>
                  <div className="flex justify-between gap-2"><dt>ENV</dt><dd dir="ltr">{tenant.zatcaEnvironment}</dd></div>
                </dl>
                <p className="mt-2 text-xs leading-relaxed text-slate-500">{tenant.address}</p>
                <div className="mt-2 flex items-center gap-2 text-[11px]">
                  <span className={isSubscriptionUsable(tenant) ? "font-bold text-emerald-700" : "font-bold text-rose-700"}>
                    الاشتراك: {isSubscriptionUsable(tenant) ? "مفعّل" : tenant.subscription?.status ?? "غير مسجّل"}
                  </span>
                  {!isSubscriptionUsable(tenant) && isAdmin && (
                    <a className="font-bold text-brand-700 underline" href={`/subscription?tenantId=${encodeURIComponent(tenant.id)}`}>
                      تفعيل
                    </a>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn-primary !py-1.5 !text-xs"
                    disabled={isActive || busy}
                    onClick={() => void switchTo(tenant.id)}
                  >
                    {isActive ? "الشركة الحالية" : "تبديل إليها"}
                  </button>
                  {isAdmin && (
                    <button type="button" className="btn-soft !py-1.5 !text-xs" onClick={() => edit(tenant)}>
                      تعديل
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {isAdmin && (
        <section className="card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">{form.id ? "تعديل بيانات الشركة" : "إضافة شركة جديدة"}</h2>
            <a className="btn-soft !py-1.5 !text-[11px]" href="/users">إدارة الصلاحيات والمستخدمين</a>
          </div>
          <form onSubmit={save} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="space-y-1 text-xs font-bold">
              <span>الاسم (إنجليزي)</span>
              <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            </label>
            <label className="space-y-1 text-xs font-bold">
              <span>الاسم (عربي)</span>
              <input className="input" value={form.nameAr} onChange={(e) => setForm({ ...form, nameAr: e.target.value })} />
            </label>
            <label className="space-y-1 text-xs font-bold">
              <span>الرقم الضريبي (15 رقمًا)</span>
              <input className="input" dir="ltr" inputMode="numeric" maxLength={15} value={form.vatNumber} onChange={(e) => setForm({ ...form, vatNumber: e.target.value })} required />
            </label>
            <label className="space-y-1 text-xs font-bold">
              <span>السجل التجاري</span>
              <input className="input" dir="ltr" inputMode="numeric" value={form.crNumber} onChange={(e) => setForm({ ...form, crNumber: e.target.value })} />
            </label>
            <label className="space-y-1 text-xs font-bold sm:col-span-2">
              <span>العنوان المسجّل</span>
              <input className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} required />
            </label>
            <label className="space-y-1 text-xs font-bold">
              <span>المدينة</span>
              <input className="input" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
            </label>
            <label className="space-y-1 text-xs font-bold">
              <span>المنطقة</span>
              <input className="input" value={form.region} onChange={(e) => setForm({ ...form, region: e.target.value })} />
            </label>
            <label className="space-y-1 text-xs font-bold">
              <span>الدولة</span>
              <input className="input" dir="ltr" maxLength={2} value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value.toUpperCase() })} />
            </label>
            <label className="space-y-1 text-xs font-bold">
              <span>الهاتف</span>
              <input className="input" dir="ltr" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </label>
            <label className="space-y-1 text-xs font-bold">
              <span>البريد الإلكتروني</span>
              <input className="input" dir="ltr" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </label>
            <label className="space-y-1 text-xs font-bold">
              <span>نسبة الضريبة</span>
              <input className="input" dir="ltr" type="number" step="0.01" min="0" max="1" value={form.vatRate} onChange={(e) => setForm({ ...form, vatRate: e.target.value })} />
            </label>
            <label className="space-y-1 text-xs font-bold">
              <span>بيئة ZATCA</span>
              <select className="input" value={form.zatcaEnvironment} onChange={(e) => setForm({ ...form, zatcaEnvironment: e.target.value })}>
                <option value="sandbox">sandbox</option>
                <option value="production">production</option>
              </select>
            </label>
            <label className="space-y-1 text-xs font-bold">
              <span>تاريخ التسجيل الضريبي</span>
              <input className="input" dir="ltr" type="date" value={form.vatRegistrationDate} onChange={(e) => setForm({ ...form, vatRegistrationDate: e.target.value })} />
            </label>
            <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-3">
              <button className="btn-primary" disabled={busy}>{form.id ? "حفظ التعديل" : "إضافة الشركة"}</button>
              {form.id && (
                <button type="button" className="btn-soft" onClick={() => setForm(emptyForm)}>إلغاء</button>
              )}
            </div>
          </form>
        </section>
      )}

      {isAdmin && (
        <section className="card space-y-4">
          <div>
            <h2 className="font-semibold">توليد CSR للشركة النشطة</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              يُبنى CSR محلياً من اسم الشركة ورقمها الضريبي والسجل التجاري وبيانات الفرع — بلا إرسال لأي جهة. مطلوب لطلب Compliance CSID.
            </p>
          </div>
          {active && (
            <div className="grid gap-2 border border-slate-200 bg-slate-50 p-3 font-mono text-[11px]" dir="ltr">
              <span>C=SA · O={active.nameAr ?? active.name} · UID={active.vatNumber}</span>
              <span>serialNumber={active.crNumber ?? "—"} · template={csr?.certificateTemplateName ?? (active.zatcaEnvironment === "sandbox" ? "TSTZATCA-Code-Signing" : "ZATCA-Code-Signing")}</span>
            </div>
          )}
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1 text-xs font-bold">
              <span>الفرع / الجهاز</span>
              <select className="input" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                <option value="">الفرع الأول تلقائياً</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name} — {b.deviceName ?? b.code}</option>)}
              </select>
            </label>
            <label className="space-y-1 text-xs font-bold">
              <span>المنحنى</span>
              <select className="input" dir="ltr" value={curve} onChange={(e) => setCurve(e.target.value)}>
                <option value="secp256k1">secp256k1</option>
                <option value="P-256">P-256</option>
              </select>
            </label>
            <button type="button" className="btn-primary" onClick={() => void generateCsr()} disabled={busy || !active}>
              توليد CSR
            </button>
          </div>

          {csr && (
            <div className="space-y-3">
              <table className="w-full border-collapse text-xs">
                <thead><tr className="border-b border-slate-300 text-right"><th className="p-2">الحقل</th><th className="p-2" dir="ltr">OID</th><th className="p-2">القيمة</th></tr></thead>
                <tbody>
                  {csr.fields.map((field) => (
                    <tr key={field.key} className="border-b border-slate-100">
                      <td className="p-2 font-bold">{field.key}</td>
                      <td className="p-2 font-mono text-[10px]" dir="ltr">{field.oid}</td>
                      <td className="p-2" dir={field.key === "O" || field.key === "OU" || field.key === "CN" ? "rtl" : "ltr"}>{field.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="grid gap-3 lg:grid-cols-2">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold">CSR (PEM)</span>
                    <button type="button" className="btn-soft !py-1 !text-[11px]" onClick={() => download("company.csr", csr.csrPem)}>تنزيل</button>
                  </div>
                  <textarea className="input h-40 font-mono text-[10px]" dir="ltr" readOnly value={csr.csrPem} />
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold">المفتاح العام (PEM)</span>
                    <button type="button" className="btn-soft !py-1 !text-[11px]" onClick={() => download("company.pub", csr.publicKeyPem)}>تنزيل</button>
                  </div>
                  <textarea className="input h-40 font-mono text-[10px]" dir="ltr" readOnly value={csr.publicKeyPem} />
                  <p className="rounded border border-emerald-300 bg-emerald-50 p-2 text-[11px] leading-relaxed text-emerald-900">
                    المفتاح الخاص لا يظهر هنا ولا يُرسل إلى المتصفح: خزّنه الخادم مشفّراً (AES-256-GCM)،
                    ويربطه بالفرع تلقائياً عند إكمال الـ onboarding، ثم يحذف النسخة المعلّقة.
                  </p>
                </div>
              </div>
              <ul className="list-inside list-disc space-y-1 rounded border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                {csr.warnings.map((warning) => <li key={warning}>{warning}</li>)}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
