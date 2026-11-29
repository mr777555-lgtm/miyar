"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { DocumentForm } from "@/components/documents/DocumentForm";
import { DocumentSheet } from "@/components/documents/DocumentSheet";
import { EmptyState, PageHeading, StatTile, StatusPill } from "@/components/ui/Primitives";
import { paymentLabel, salesOrderStatusLabel, statusToneOf } from "@/lib/document-view";
import { salesOrderToDocument } from "@/lib/document-print";
import { formatCurrency, formatDateAr } from "@/lib/utils";

type OrderListItem = {
  id: string; number: string; status: string; orderDate: string;
  stockReserved: boolean; total: string; paymentMethod: string;
  customer: { name: string; nameAr: string | null } | null;
  quotation: { number: string } | null;
  _count: { lines: number; invoices: number };
};

type Seller = { name: string; nameAr: string | null; vatNumber: string; crNumber: string | null; address: string };

/** مفتاح لكل محاولة إرسال — يعمل حتى بلا Secure Context على POS المحلي. */
const attemptKey = (prefix: string) => {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return `${prefix}-${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
};

type OrderDetail = {
  id: string; number: string; status: string; orderDate: string; deliveryDate: string | null;
  paymentMethod: string; notes: string | null; stockReserved: boolean;
  subtotal: string; discountAmount: string; vatRate: string; vatAmount: string; total: string;
  tenant: Seller;
  customer: {
    name: string; nameAr: string | null; vatNumber: string | null;
    crNumber: string | null; address: string | null; phone: string | null;
  };
  quotation: { number: string } | null;
  invoices: Array<{ id: string; invoiceNumber: string; totalIncludingVat: string }>;
  lines: Array<{
    id: string; itemName: string; itemCode: string | null; description: string | null;
    quantity: string; invoicedQuantity: string; unitPrice: string; discountAmount: string;
    taxRate: string; taxAmount: string; lineTotal: string;
  }>;
};

export default function SalesOrdersPage() {
  const [items, setItems] = useState<OrderListItem[]>([]);
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("BANK_TRANSFER");
  const [invoiceQty, setInvoiceQty] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<{ text: string; href?: string; label?: string } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/sales-orders");
    setItems((await res.json()).salesOrders ?? []);
  }, []);

  useEffect(() => { load(); }, [load]);

  async function openDetail(id: string) {
    setError("");
    const res = await fetch(`/api/sales-orders/${id}`);
    if (!res.ok) return setError("تعذّر تحميل أمر البيع");
    const d = (await res.json()).salesOrder as OrderDetail;
    setDetail(d);
    const defaults: Record<string, string> = {};
    for (const line of d.lines) {
      const remaining = Number(line.quantity) - Number(line.invoicedQuantity);
      if (remaining > 0.0001) defaults[line.id] = String(remaining);
    }
    setInvoiceQty(defaults);
  }

  async function changeStatus(id: string, status: string) {
    setBusy(id + status); setError("");
    const res = await fetch(`/api/sales-orders/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (!res.ok) setError(data.error ?? "تعذّر تغيير الحالة");
    else { await load(); if (detail?.id === id) await openDetail(id); }
    setBusy("");
  }

  async function invoice(id: string, quantities?: Record<string, number>) {
    setBusy(id + "invoice"); setError("");
    const res = await fetch(`/api/sales-orders/${id}/invoice`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        paymentMethod,
        idempotencyKey: attemptKey("order-invoice"),
        ...(quantities ? { quantities } : {}),
      }),
    });
    const data = await res.json();
    if (!res.ok) setError(data.error ?? "تعذّر إصدار الفاتورة");
    else {
      setNotice({
        text: `تم إصدار الفاتورة ${data.invoiceNumber} · ${data.orderStatus === "INVOICED" ? "اكتمل فوترة الأمر" : "فوترة جزئية"}`,
        href: `/invoices/${data.invoiceId}/print`,
        label: "طباعة الفاتورة",
      });
      await load(); if (detail?.id === id) await openDetail(id);
    }
    setBusy("");
  }

  const count = (s: string) => items.filter((o) => o.status === s).length;

  /** الكميات المتبقية بعد خصم المحجوز منه، مع تجاهل القيم الفارغة أو الصفر */
  function selectedQuantities(d: OrderDetail) {
    const out: Record<string, number> = {};
    for (const line of d.lines) {
      const q = Number(invoiceQty[line.id]);
      if (Number.isFinite(q) && q > 0) out[line.id] = q;
    }
    return out;
  }

  function selectionError(d: OrderDetail) {
    const picked = selectedQuantities(d);
    if (Object.keys(picked).length === 0) return "أدخل كمية واحدة على الأقل";
    for (const line of d.lines) {
      const q = picked[line.id];
      if (q === undefined) continue;
      const remaining = Number(line.quantity) - Number(line.invoicedQuantity);
      if (q > remaining + 0.0001) return `الكمية المحددة لصنف «${line.itemName}» تتجاوز المتبقي (${remaining})`;
    }
    return "";
  }

  function selectionTotal(d: OrderDetail) {
    const picked = selectedQuantities(d);
    let total = 0;
    for (const line of d.lines) {
      const q = picked[line.id];
      if (!q) continue;
      const discount = Number(line.discountAmount) * (q / Number(line.quantity));
      const net = q * Number(line.unitPrice) - discount;
      total += net * (1 + Number(line.taxRate));
    }
    return total;
  }

  return (
    <div className="space-y-6">
      <PageHeading
        title="أوامر البيع"
        subtitle="تأكيد الطلب يحجز المخزون، والإصدار يحوّل الأمر إلى فاتورة ZATCA بفوترة جزئية عند الحاجة."
        action={
          <button className="btn-primary" onClick={() => { setShowForm((v) => !v); setNotice(null); }}>
            {showForm ? "إخفاء النموذج" : "+ أمر بيع جديد"}
          </button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="إجمالي الأوامر" value={items.length} />
        <StatTile label="مسودات" value={count("DRAFT")} />
        <StatTile label="مؤكدة ومحجوزة" value={count("CONFIRMED")} accent />
        <StatTile label="مفوّترة بالكامل" value={count("INVOICED")} />
      </div>

      {notice && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <span className="font-bold">✅ {notice.text}</span>
          <div className="flex items-center gap-3">
            {notice.href && <Link className="font-bold underline" href={notice.href}>{notice.label}</Link>}
            <button onClick={() => setNotice(null)} className="text-emerald-600">✕</button>
          </div>
        </div>
      )}
      {error && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-bold text-rose-700">{error}</p>}

      {showForm && (
        <section className="card !p-6">
          <h2 className="mb-5 text-lg font-extrabold text-slate-800">أمر بيع جديد</h2>
          <DocumentForm kind="sales-order" onCreated={(id, number) => {
            setNotice({ text: `تم إنشاء أمر البيع ${number} — أكّده لحجز المخزون` });
            setShowForm(false);
            load(); openDetail(id);
          }} />
        </section>
      )}

      <section className="card overflow-x-auto !p-0">
        <table className="w-full min-w-[980px] text-sm">
          <thead className="border-b bg-slate-50 text-[11px] font-bold text-slate-500">
            <tr>
              <th className="p-3 text-right">الرقم</th>
              <th className="p-3 text-right">العميل</th>
              <th className="p-3 text-right">التاريخ</th>
              <th className="p-3 text-right">عرض السعر</th>
              <th className="p-3 text-center">الفواتير</th>
              <th className="p-3 text-right">الحالة</th>
              <th className="p-3 text-left">الإجمالي</th>
              <th className="p-3 text-left">إجراءات</th>
            </tr>
          </thead>
          <tbody>
            {items.map((o) => (
              <tr key={o.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60">
                <td className="p-3 font-mono font-bold text-slate-800" dir="ltr">{o.number}</td>
                <td className="p-3 font-semibold">{o.customer?.nameAr ?? o.customer?.name ?? "—"}</td>
                <td className="p-3 text-slate-500">{formatDateAr(o.orderDate)}</td>
                <td className="p-3 font-mono text-[11px] text-slate-500" dir="ltr">{o.quotation?.number ?? "—"}</td>
                <td className="p-3 text-center text-slate-500">{o._count.invoices}</td>
                <td className="p-3"><StatusPill label={salesOrderStatusLabel[o.status as keyof typeof salesOrderStatusLabel] ?? o.status} tone={statusToneOf(o.status)} /></td>
                <td className="p-3 text-left font-bold text-brand-700" dir="ltr">{formatCurrency(Number(o.total))}</td>
                <td className="p-3 text-left">
                  <div className="flex flex-wrap justify-end gap-2 text-[11px] font-bold">
                    <button className="text-slate-600 hover:text-brand-700" onClick={() => openDetail(o.id)}>عرض</button>
                    <Link className="text-slate-600 hover:text-brand-700" href={`/sales-orders/${o.id}/print`}>طباعة</Link>
                    {o.status === "DRAFT" && (
                      <button disabled={busy === o.id + "CONFIRMED"} className="rounded-md bg-brand-600 px-2 py-1 text-white hover:bg-brand-700 disabled:opacity-50" onClick={() => changeStatus(o.id, "CONFIRMED")}>
                        تأكيد وحجز المخزون
                      </button>
                    )}
                    {["CONFIRMED", "PARTIALLY_INVOICED"].includes(o.status) && (
                      <button disabled={busy === o.id + "invoice"} className="rounded-md bg-slate-800 px-2 py-1 text-white hover:bg-slate-900 disabled:opacity-50" onClick={() => invoice(o.id)}>
                        {o.status === "PARTIALLY_INVOICED" ? "فوترة المتبقي" : "إصدار فاتورة"}
                      </button>
                    )}
                    {o.status === "INVOICED" && (
                      <button disabled={busy === o.id + "DELIVERED"} className="text-emerald-700 hover:underline" onClick={() => changeStatus(o.id, "DELIVERED")}>تسليم</button>
                    )}
                    {["DRAFT", "CONFIRMED"].includes(o.status) && (
                      <button disabled={busy === o.id + "CANCELLED"} className="text-rose-600 hover:underline" onClick={() => changeStatus(o.id, "CANCELLED")}>إلغاء</button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {items.length === 0 && (
          <EmptyState title="لا توجد أوامر بيع بعد" hint="أنشئ أمر بيع جديداً أو حوّل عرض سعر مقبول، ثم أكّده لحجز المخزون قبل إصدار الفاتورة." />
        )}
      </section>

      {detail && (
        <section className="space-y-4">
          <div className="no-print flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-extrabold text-slate-800">معاينة أمر البيع · <span className="font-mono text-brand-700" dir="ltr">{detail.number}</span></h2>
            <div className="flex flex-wrap items-center gap-2">
              <select className="input !w-auto !py-2 text-xs" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} title="طريقة الدفع عند الفوترة">
                {Object.entries(paymentLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <Link className="btn border border-slate-200 bg-white text-slate-600" href={`/sales-orders/${detail.id}/print`}>طباعة A4 / حراري</Link>
              {["CONFIRMED", "PARTIALLY_INVOICED"].includes(detail.status) && (
                <button
                  className="btn border border-brand-200 bg-white text-brand-700 hover:bg-brand-50"
                  disabled={busy === detail.id + "invoice"}
                  onClick={() => invoice(detail.id)}
                >
                  فوترة كل المتبقي
                </button>
              )}
              <button className="btn border border-slate-200 bg-white text-slate-500" onClick={() => setDetail(null)}>إغلاق</button>
            </div>
          </div>
          {detail.invoices.length > 0 && (
            <div className="no-print flex flex-wrap items-center gap-3 rounded-xl border border-brand-100 bg-brand-50/50 px-4 py-3 text-xs">
              <span className="font-bold text-brand-800">الفواتير المرتبطة:</span>
              {detail.invoices.map((inv) => (
                <Link key={inv.id} href={`/invoices/${inv.id}/print`} className="font-mono font-bold text-brand-700 underline" dir="ltr">
                  {inv.invoiceNumber} ({formatCurrency(Number(inv.totalIncludingVat))})
                </Link>
              ))}
            </div>
          )}
          {["CONFIRMED", "PARTIALLY_INVOICED"].includes(detail.status) &&
            detail.lines.some((l) => Number(l.quantity) - Number(l.invoicedQuantity) > 0.0001) && (
              <div className="no-print card !p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-800">فوترة جزئية</h3>
                    <p className="text-[11px] text-slate-500">حدّد الكمية المراد فوترتها من كل صنف — الباقي يظل مفتوحًا في أمر البيع.</p>
                    <p className="mt-1 text-[11px] font-bold text-brand-700">
                      إجمالي الفاتورة المُوقَّعة: {formatCurrency(selectionTotal(detail))}
                      <span className="ms-2 font-normal text-slate-400">({Object.keys(selectedQuantities(detail)).length} أصناف)</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      className="btn btn-soft !py-2 !text-xs"
                      onClick={() => {
                        const all: Record<string, string> = {};
                        for (const line of detail.lines) {
                          const remaining = Number(line.quantity) - Number(line.invoicedQuantity);
                          if (remaining > 0.0001) all[line.id] = String(remaining);
                        }
                        setInvoiceQty(all);
                        setError("");
                      }}
                    >
                      تحديد الكل
                    </button>
                    <button
                      className="btn-primary !py-2 !text-xs"
                      disabled={busy === detail.id + "invoice"}
                      onClick={() => {
                        const problem = selectionError(detail);
                        if (problem) return setError(problem);
                        invoice(detail.id, selectedQuantities(detail));
                      }}
                    >
                      فوترة الكمية المحددة
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full min-w-[600px] text-xs">
                    <thead className="bg-slate-50 font-bold text-slate-500">
                      <tr>
                        <th className="p-2 text-right">الصنف</th>
                        <th className="p-2 text-center">الكمية</th>
                        <th className="p-2 text-center">فوّر سابقًا</th>
                        <th className="p-2 text-center">المتبقي</th>
                        <th className="w-32 p-2 text-center">للفوترة الآن</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.lines.filter((l) => Number(l.quantity) - Number(l.invoicedQuantity) > 0.0001).map((l) => {
                        const remaining = Number(l.quantity) - Number(l.invoicedQuantity);
                        return (
                          <tr key={l.id} className="border-t border-slate-100">
                            <td className="p-2 font-semibold">{l.itemName}</td>
                            <td className="p-2 text-center" dir="ltr">{Number(l.quantity).toLocaleString("en-US")}</td>
                            <td className="p-2 text-center text-slate-500" dir="ltr">{Number(l.invoicedQuantity).toLocaleString("en-US")}</td>
                            <td className="p-2 text-center font-bold text-brand-700" dir="ltr">{remaining.toLocaleString("en-US")}</td>
                            <td className="p-2">
                              <input
                                className={`input !py-1.5 text-center ${Number(invoiceQty[l.id]) > remaining + 0.0001 ? "!border-rose-400 !ring-2 !ring-rose-100" : ""}`}
                                type="number" min="0" max={remaining} step="0.01" inputMode="decimal" dir="ltr"
                                value={invoiceQty[l.id] ?? ""}
                                onChange={(e) => setInvoiceQty((p) => ({ ...p, [l.id]: e.target.value }))}
                                aria-label={`الكمية المراد فوترتها من ${l.itemName}`}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          <div className="rounded-2xl bg-slate-100 p-3 sm:p-6">
            <DocumentSheet data={salesOrderToDocument({
              ...detail,
              lines: detail.lines,
              customer: detail.customer,
              quotation: detail.quotation,
            }, detail.tenant)} />
          </div>
        </section>
      )}
    </div>
  );
}
