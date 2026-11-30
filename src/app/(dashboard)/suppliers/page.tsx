"use client";

import { useCallback, useEffect, useState } from "react";
import { EmptyState, PageHeading, StatTile } from "@/components/ui/Primitives";
import { formatCurrency } from "@/lib/utils";

type Payable = { balance: number; invoiceTotal: number; paidTotal: number };

type Supplier = {
  id: string; name: string; nameAr: string | null; vatNumber: string | null;
  crNumber: string | null; contactName: string | null; phone: string | null;
  email: string | null; isActive: boolean;
};

function attemptKey() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return `supplier-${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export default function SuppliersPage() {
  const [items, setItems] = useState<Supplier[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ name: "", nameAr: "", vatNumber: "", crNumber: "", contactName: "", phone: "", email: "", address: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [balances, setBalances] = useState<Record<string, Payable>>({});

  const load = useCallback(async () => {
    const res = await fetch("/api/suppliers");
    setItems((await res.json()).suppliers ?? []);
  }, []);

  useEffect(() => { load(); }, [load]);

  async function toggleActive(item: Supplier) {
    setError(""); setNotice("");
    const res = await fetch(`/api/suppliers/${item.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ isActive: !item.isActive }),
    });
    const data = await res.json();
    if (!res.ok) return setError(data.error ?? "تعذّر تغيير حالة المورد");
    setNotice(data.supplier.isActive ? `تم تفعيل ${data.supplier.name}` : `تم إيقاف ${data.supplier.name}`);
    await load();
  }

  async function loadBalance(id: string) {
    setError("");
    const res = await fetch(`/api/suppliers/${id}/payables`);
    const data = await res.json();
    if (!res.ok) return setError(data.error ?? "تعذّر حساب الذمم");
    setBalances((current) => ({ ...current, [id]: data.payables }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setNotice(""); setBusy(true);
    try {
      const res = await fetch("/api/suppliers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...form,
          nameAr: form.nameAr || null,
          vatNumber: form.vatNumber || null,
          crNumber: form.crNumber || null,
          contactName: form.contactName || null,
          phone: form.phone || null,
          email: form.email || null,
          address: form.address || null,
          idempotencyKey: attemptKey(),
        }),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.error ?? "تعذّر إضافة المورد");
      setNotice(data.replayed ? "المورد مسجّل مسبقاً — لم يُنشأ duplicate" : `تمت إضافة المورد ${data.name}`);
      setForm({ name: "", nameAr: "", vatNumber: "", crNumber: "", contactName: "", phone: "", email: "", address: "" });
      setShowForm(false);
      await load();
    } catch {
      setError("تعذّر الاتصال بالخادم");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeading
        title="الموردون"
        subtitle="سجل الموردين على مستوى الشركة. الذمم الدائنة مشتقة من فواتير المورد مطروحاً منها سندات الدفع، ولا رصيد يدوي قابل للتعديل."
        action={<button className="btn-primary" onClick={() => { setShowForm((v) => !v); setNotice(""); }}>{showForm ? "إخفاء النموذج" : "+ مورد جديد"}</button>}
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatTile label="إجمالي الموردين" value={items.length} />
        <StatTile label="نشط" value={items.filter((s) => s.isActive).length} accent />
        <StatTile label="برقم ضريبي" value={items.filter((s) => Boolean(s.vatNumber)).length} />
      </div>
      {error && <p className="rounded-xl bg-danger-50 px-4 py-3 text-sm font-bold text-danger-700">{error}</p>}
      {notice && <p className="rounded-xl bg-success-50 px-4 py-3 text-sm font-bold text-success-700">✅ {notice}</p>}

      {showForm && (
        <section className="card !p-6">
          <h2 className="mb-5 text-lg font-extrabold text-slate-800">مورد جديد</h2>
          <form onSubmit={submit} className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <div><label className="label">الاسم *</label><input className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div><label className="label">الاسم بالعربية</label><input className="input" value={form.nameAr} onChange={(e) => setForm({ ...form, nameAr: e.target.value })} /></div>
            <div><label className="label">الرقم الضريبي</label><input className="input" dir="ltr" maxLength={15} value={form.vatNumber} onChange={(e) => setForm({ ...form, vatNumber: e.target.value })} placeholder="300000000000003" /></div>
            <div><label className="label">السجل التجاري</label><input className="input" dir="ltr" value={form.crNumber} onChange={(e) => setForm({ ...form, crNumber: e.target.value })} /></div>
            <div><label className="label">المسؤول</label><input className="input" value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} /></div>
            <div><label className="label">الهاتف</label><input className="input" dir="ltr" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
            <div><label className="label">البريد</label><input className="input" type="email" dir="ltr" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
            <div><label className="label">العنوان</label><input className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
            <div className="md:col-span-2 xl:col-span-4"><button className="btn-primary" disabled={busy}>{busy ? "جارٍ الحفظ…" : "حفظ المورد"}</button></div>
          </form>
        </section>
      )}

      <section className="card overflow-x-auto !p-0">
        {items.length === 0 ? <EmptyState title="لا يوجد موردون" hint="أضف أول مورد قبل إنشاء أمر شراء." /> : (
          <table className="w-full min-w-[820px] text-sm">
            <thead className="border-b bg-slate-50 text-[11px] font-bold text-slate-500">
              <tr><th className="p-3 text-right">المورد</th><th className="p-3 text-right">الرقم الضريبي</th><th className="p-3 text-right">المسؤول</th><th className="p-3 text-right">الهاتف</th><th className="p-3 text-left">الذمم المشتقة</th><th className="p-3 text-center">الحالة</th></tr>
            </thead>
            <tbody>
              {items.map((s) => (
                <tr key={s.id} className="border-b border-slate-100 last:border-0">
                  <td className="p-3 font-bold text-slate-800">{s.nameAr || s.name}</td>
                  <td className="p-3 font-mono text-xs" dir="ltr">{s.vatNumber || "—"}</td>
                  <td className="p-3">{s.contactName || "—"}</td>
                  <td className="p-3 font-mono text-xs" dir="ltr">{s.phone || "—"}</td>
                  <td className="p-3 text-left">
                    {balances[s.id] ? (
                      <span className="font-mono font-bold" dir="ltr">{formatCurrency(balances[s.id].balance)}</span>
                    ) : (
                      <button className="font-bold text-brass-700 underline" onClick={() => loadBalance(s.id)}>احسب الرصيد</button>
                    )}
                  </td>
                  <td className="p-3 text-center">
                    <span className={s.isActive ? "text-success-700" : "text-danger-700"}>{s.isActive ? "نشط" : "موقوف"}</span>
                    <button className="mr-2 font-bold text-brass-700 underline" onClick={() => toggleActive(s)}>
                      {s.isActive ? "إيقاف" : "تفعيل"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
