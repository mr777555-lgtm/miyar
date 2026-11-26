"use client";

import { useEffect, useState } from "react";
import { Pager } from "@/components/ui/Pager";
import { formatCurrency } from "@/lib/utils";

type Stock = {
  id: string; quantity: string;
  product: { name: string; nameAr: string | null; reorderLevel: string; purchasePrice: string };
  branch: { name: string };
};

export default function InventoryPage() {
  const [stocks, setStocks] = useState<Stock[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [form, setForm] = useState({ productId: "", branchId: "", quantity: "", note: "" });
  const [error, setError] = useState("");

  async function load(target = page) {
    const res = await fetch(`/api/inventory?page=${target}&limit=200`);
    const data = await res.json();
    setStocks(data.stocks ?? []);
    setTotalPages(data.pagination?.totalPages ?? 1);
  }
  useEffect(() => { void load(page); }, [page]);

  async function adjust(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/inventory", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        productId: form.productId,
        branchId: form.branchId,
        quantity: Number(form.quantity),
        note: form.note,
      }),
    });
    if (!res.ok) {
      setError((await res.json()).error ?? "تعذّر التسوية");
      return;
    }
    setError("");
    setForm({ productId: "", branchId: "", quantity: "", note: "" });
    if (page === 1) void load(1);
    else setPage(1);
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">المخزون</h1>
      <form onSubmit={adjust} className="card grid gap-3 sm:grid-cols-5">
        <input className="input" placeholder="معرّف المنتج (UUID)" value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })} required />
        <input className="input" placeholder="معرّف الفرع (UUID)" value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })} required />
        <input className="input" type="number" step="0.01" placeholder="الكمية (+ أو -)" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} required />
        <input className="input" placeholder="ملاحظة" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        <button className="btn-primary">تسوية</button>
        {error && <p className="text-sm text-red-600 sm:col-span-5">{error}</p>}
      </form>

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b text-right text-slate-500">
            <tr><th className="p-2">المنتج</th><th className="p-2">الفرع</th><th className="p-2">الرصيد</th><th className="p-2">حد إعادة الطلب</th></tr>
          </thead>
          <tbody>
            {stocks.map((s) => {
              const qty = Number(s.quantity);
              const min = Number(s.product.reorderLevel);
              return (
                <tr key={s.id} className="border-b last:border-0">
                  <td className="p-2 font-medium">{s.product.nameAr ?? s.product.name}</td>
                  <td className="p-2">{s.branch.name}</td>
                  <td className={`p-2 font-semibold ${qty <= min && min > 0 ? "text-red-600" : "text-brand-700"}`}>{qty}</td>
                  <td className="p-2 text-slate-500">{min}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <Pager page={page} totalPages={totalPages} onChange={setPage} />
      </div>
    </div>
  );
}
