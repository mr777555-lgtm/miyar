"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Pager } from "@/components/ui/Pager";
import { PageHeading } from "@/components/ui/Primitives";
import { formatCurrency } from "@/lib/utils";

type Product = {
  id: string; name: string; nameAr: string | null; sku: string | null;
  barcode: string | null; salePrice: string; vatRate: string;
};

export default function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [form, setForm] = useState({ name: "", nameAr: "", sku: "", barcode: "", salePrice: "" });
  const [error, setError] = useState("");

  async function load(target = page) {
    const res = await fetch(`/api/products?page=${target}&limit=200`);
    const data = await res.json();
    setProducts(data.products ?? []);
    setTotalPages(data.pagination?.totalPages ?? 1);
  }

  useEffect(() => { void load(page); }, [page]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const res = await fetch("/api/products", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...form, salePrice: Number(form.salePrice) }),
    });
    if (!res.ok) {
      const data = await res.json();
      setError(data.error ?? "تعذّر الحفظ");
      return;
    }
    setForm({ name: "", nameAr: "", sku: "", barcode: "", salePrice: "" });
    if (page === 1) void load(1);
    else setPage(1);
  }

  return (
    <div className="space-y-6">
      <PageHeading
        title="المنتجات"
        subtitle="أضف صنفاً يدوياً أو استورد قائمة أسعار كاملة"
        action={<Link href="/products/import" className="btn-primary">استيراد من Excel / PDF ↗</Link>}
      />
      <form onSubmit={create} className="card grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <input className="input" placeholder="الاسم" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
        <input className="input" placeholder="الاسم بالعربية" value={form.nameAr} onChange={(e) => setForm({ ...form, nameAr: e.target.value })} />
        <input className="input" placeholder="SKU" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
        <input className="input" placeholder="الباركود" value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} />
        <input className="input" type="number" step="0.01" placeholder="سعر البيع" value={form.salePrice} onChange={(e) => setForm({ ...form, salePrice: e.target.value })} required />
        <button className="btn-primary">إضافة منتج</button>
        {error && <p className="text-sm text-red-600 sm:col-span-6">{error}</p>}
      </form>

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b text-right text-slate-500">
            <tr><th className="p-2">المنتج</th><th className="p-2">SKU</th><th className="p-2">الباركود</th><th className="p-2">السعر</th></tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id} className="border-b last:border-0">
                <td className="p-2 font-medium">{p.nameAr ?? p.name}</td>
                <td className="p-2 text-slate-500">{p.sku ?? "—"}</td>
                <td className="p-2 text-slate-500" dir="ltr">{p.barcode ?? "—"}</td>
                <td className="p-2 text-brand-700">{formatCurrency(Number(p.salePrice))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Pager page={page} totalPages={totalPages} onChange={setPage} />
      </div>
    </div>
  );
}
