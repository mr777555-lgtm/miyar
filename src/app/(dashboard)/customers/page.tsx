"use client";

import { useEffect, useState } from "react";

type Customer = {
  id: string; name: string; nameAr: string | null; type: string;
  vatNumber: string | null; crNumber: string | null; phone: string | null;
};

export default function CustomersPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [form, setForm] = useState({ name: "", nameAr: "", type: "INDIVIDUAL", vatNumber: "", crNumber: "", phone: "" });
  const [error, setError] = useState("");

  async function load() {
    const res = await fetch("/api/customers");
    setCustomers((await res.json()).customers ?? []);
  }
  useEffect(() => { load(); }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/customers", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(form),
    });
    if (!res.ok) {
      setError((await res.json()).error ?? "تعذّر الحفظ");
      return;
    }
    setError("");
    setForm({ name: "", nameAr: "", type: "INDIVIDUAL", vatNumber: "", crNumber: "", phone: "" });
    load();
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">العملاء</h1>
      <form onSubmit={create} className="card grid gap-3 sm:grid-cols-4">
        <input className="input" placeholder="الاسم" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
        <input className="input" placeholder="الاسم بالعربية" value={form.nameAr} onChange={(e) => setForm({ ...form, nameAr: e.target.value })} />
        <select className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
          <option value="INDIVIDUAL">فرد (B2C)</option>
          <option value="BUSINESS">شركة (B2B)</option>
        </select>
        <input className="input" placeholder="الرقم الضريبي" value={form.vatNumber} onChange={(e) => setForm({ ...form, vatNumber: e.target.value })} />
        <input className="input" placeholder="السجل التجاري" value={form.crNumber} onChange={(e) => setForm({ ...form, crNumber: e.target.value })} />
        <input className="input" placeholder="الجوال" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        <button className="btn-primary">إضافة عميل</button>
        {error && <p className="text-sm text-red-600 sm:col-span-4">{error}</p>}
      </form>

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b text-right text-slate-500">
            <tr><th className="p-2">العميل</th><th className="p-2">النوع</th><th className="p-2">الرقم الضريبي</th><th className="p-2">الجوال</th></tr>
          </thead>
          <tbody>
            {customers.map((c) => (
              <tr key={c.id} className="border-b last:border-0">
                <td className="p-2 font-medium">{c.nameAr ?? c.name}</td>
                <td className="p-2">{c.type === "BUSINESS" ? "شركة" : "فرد"}</td>
                <td className="p-2" dir="ltr">{c.vatNumber ?? "—"}</td>
                <td className="p-2" dir="ltr">{c.phone ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
