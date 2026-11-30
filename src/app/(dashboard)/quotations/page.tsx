"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { DocumentForm } from "@/components/documents/DocumentForm";
import { QuotationSheet } from "@/components/documents/QuotationSheet";
import { EmptyState, PageHeading, StatTile, StatusPill } from "@/components/ui/Primitives";
import { quotationStatusLabel, statusToneOf } from "@/lib/document-view";
import { quotationToSheet } from "@/lib/quotation-sheet";
import { DEFAULT_UI_THEME, type UiTheme } from "@/lib/theme";
import { formatCurrency, formatDateAr } from "@/lib/utils";

type QuoteListItem = {
  id: string; number: string; status: string; issueDate: string; validUntil: string;
  reference: string | null; total: string;
  customer: { name: string; nameAr: string | null } | null;
  _count: { lines: number };
};

type Seller = {
  name: string; nameAr: string | null; vatNumber: string; crNumber: string | null; address: string;
  phone?: string | null; email?: string | null; city?: string | null; region?: string | null;
};

type QuoteDetail = {
  id: string; number: string; status: string; issueDate: string; validUntil: string;
  reference: string | null; notes: string | null; terms: string | null;
  documentCurrency?: string; fxRateToSar?: string; fxSource?: string | null; fxEffectiveDate?: string | null;
  subtotal: string; discountAmount: string; vatRate: string; vatAmount: string; total: string;
  tenant: Seller;
  customer: {
    name: string; nameAr: string | null; vatNumber: string | null;
    crNumber: string | null; address: string | null; phone: string | null;
    email?: string | null; city?: string | null;
  };
  lines: Array<{
    itemName: string; itemCode: string | null; description: string | null;
    quantity: string; unitPrice: string; discountAmount: string;
    taxRate: string; taxAmount: string; lineTotal: string;
  }>;
};

export default function QuotationsPage() {
  const [items, setItems] = useState<QuoteListItem[]>([]);
  const [detail, setDetail] = useState<QuoteDetail | null>(null);
  const [theme, setTheme] = useState<UiTheme>({ ...DEFAULT_UI_THEME });
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<{ text: string; href?: string; label?: string } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/quotations");
    setItems((await res.json()).quotations ?? []);
  }, []);

  useEffect(() => { load(); }, [load]);

  async function openDetail(id: string) {
    setError("");
    const [res, themeRes] = await Promise.all([
      fetch(`/api/quotations/${id}`),
      fetch("/api/settings/theme"),
    ]);
    if (!res.ok) return setError("تعذّر تحميل عرض السعر");
    setDetail((await res.json()).quotation);
    if (themeRes.ok) setTheme(await themeRes.json());
  }

  async function changeStatus(id: string, status: string) {
    setBusy(id + status); setError("");
    const res = await fetch(`/api/quotations/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) setError((await res.json()).error ?? "تعذّر تغيير الحالة");
    else { await load(); if (detail?.id === id) await openDetail(id); }
    setBusy("");
  }

  async function convert(id: string) {
    setBusy(id + "convert"); setError("");
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    const key = `quotation-convert-${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
    const res = await fetch(`/api/quotations/${id}/convert`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ idempotencyKey: key }),
    });
    const data = await res.json();
    if (!res.ok) setError(data.error ?? "تعذّر التحويل");
    else {
      setNotice({ text: `تم إنشاء أمر البيع ${data.number}`, href: `/sales-orders/${data.salesOrderId}/print`, label: "طباعة أمر البيع" });
      await load(); if (detail?.id === id) await openDetail(id);
    }
    setBusy("");
  }

  const count = (s: string) => items.filter((q) => q.status === s).length;

  return (
    <div className="space-y-6">
      <PageHeading
        title="عروض الأسعار"
        subtitle="أنشئ العرض، أرسله للعميل، ثم حوّله إلى أمر بيع بضغطة واحدة."
        action={
          <button className="btn-primary" onClick={() => { setShowForm((v) => !v); setNotice(null); }}>
            {showForm ? "إخفاء النموذج" : "+ عرض سعر جديد"}
          </button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="إجمالي العروض" value={items.length} />
        <StatTile label="مسودات" value={count("DRAFT")} />
        <StatTile label="مقبولة" value={count("ACCEPTED")} accent />
        <StatTile label="محوّلة لأوامر" value={count("CONVERTED")} />
      </div>

      {notice && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success-200 bg-success-50 px-4 py-3 text-sm text-success-800">
          <span className="font-bold">✅ {notice.text}</span>
          <div className="flex items-center gap-3">
            {notice.href && <Link className="font-bold underline" href={notice.href}>{notice.label}</Link>}
            <Link className="font-bold underline" href="/sales-orders">فتح أوامر البيع</Link>
            <button onClick={() => setNotice(null)} className="text-success-600">✕</button>
          </div>
        </div>
      )}
      {error && <p className="rounded-xl bg-danger-50 px-4 py-3 text-sm font-bold text-danger-700">{error}</p>}

      {showForm && (
        <section className="card !p-6">
          <h2 className="mb-5 text-lg font-extrabold text-slate-800">عرض سعر جديد</h2>
          <DocumentForm kind="quotation" onCreated={(id, number) => {
            setNotice({ text: `تم إنشاء عرض السعر ${number}` });
            setShowForm(false);
            load(); openDetail(id);
          }} />
        </section>
      )}

      <section className="card overflow-x-auto !p-0">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="border-b bg-slate-50 text-[11px] font-bold text-slate-500">
            <tr>
              <th className="p-3 text-right">الرقم</th>
              <th className="p-3 text-right">العميل</th>
              <th className="p-3 text-right">التاريخ</th>
              <th className="p-3 text-right">صالح حتى</th>
              <th className="p-3 text-center">الأصناف</th>
              <th className="p-3 text-right">الحالة</th>
              <th className="p-3 text-left">الإجمالي</th>
              <th className="p-3 text-left">إجراءات</th>
            </tr>
          </thead>
          <tbody>
            {items.map((q) => (
              <tr key={q.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60">
                <td className="p-3 font-mono font-bold text-slate-800" dir="ltr">{q.number}</td>
                <td className="p-3 font-semibold">{q.customer?.nameAr ?? q.customer?.name ?? "—"}</td>
                <td className="p-3 text-slate-500">{formatDateAr(q.issueDate)}</td>
                <td className="p-3 text-slate-500">{formatDateAr(q.validUntil)}</td>
                <td className="p-3 text-center text-slate-500">{q._count.lines}</td>
                <td className="p-3"><StatusPill label={quotationStatusLabel[q.status as keyof typeof quotationStatusLabel] ?? q.status} tone={statusToneOf(q.status)} /></td>
                <td className="p-3 text-left font-bold text-link-700" dir="ltr">{formatCurrency(Number(q.total))}</td>
                <td className="p-3 text-left">
                  <div className="flex flex-wrap justify-end gap-2 text-[11px] font-bold">
                    <button className="text-slate-600 hover:text-link-700" onClick={() => openDetail(q.id)}>عرض</button>
                    <Link className="text-slate-600 hover:text-link-700" href={`/quotations/${q.id}/print`}>طباعة</Link>
                    {q.status === "DRAFT" && (
                      <button disabled={busy === q.id + "SENT"} className="text-link-700 hover:underline" onClick={() => changeStatus(q.id, "SENT")}>إرسال</button>
                    )}
                    {q.status === "SENT" && (
                      <button disabled={busy === q.id + "ACCEPTED"} className="text-success-700 hover:underline" onClick={() => changeStatus(q.id, "ACCEPTED")}>قبول</button>
                    )}
                    {!["CONVERTED", "CANCELLED", "REJECTED", "EXPIRED"].includes(q.status) && (
                      <button disabled={busy === q.id + "convert"} className="rounded-md bg-brand-600 px-2 py-1 text-white hover:bg-brand-700 disabled:opacity-50" onClick={() => convert(q.id)}>تحويل لأمر بيع</button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {items.length === 0 && (
          <EmptyState title="لا توجد عروض أسعار بعد" hint="ابدأ بإنشاء عرض سعر لعميل من شركات خدمات الآبار، ثم حوّله إلى أمر بيع عند الموافقة." />
        )}
      </section>

      {detail && (
        <section className="space-y-4">
          <div className="no-print flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-extrabold text-slate-800">معاينة عرض السعر · <span className="font-mono text-link-700" dir="ltr">{detail.number}</span></h2>
            <div className="flex gap-2">
              <Link className="btn border border-slate-200 bg-white text-slate-600" href={`/quotations/${detail.id}/print`}>طباعة A4 / حراري</Link>
              <button className="btn border border-slate-200 bg-white text-slate-500" onClick={() => setDetail(null)}>إغلاق</button>
            </div>
          </div>
          <div className="rounded-2xl bg-slate-100 p-3 sm:p-6">
            <QuotationSheet data={quotationToSheet({
              ...detail,
              lines: detail.lines,
              customer: detail.customer,
            }, detail.tenant, theme)} />
          </div>
        </section>
      )}
    </div>
  );
}
