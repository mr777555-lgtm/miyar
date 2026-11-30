"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { DocumentForm } from "@/components/documents/DocumentForm";
import { EmptyState, PageHeading, StatTile } from "@/components/ui/Primitives";
import { formatCurrency, formatDateAr } from "@/lib/utils";

type OrderListItem = {
  id: string; number: string; status: string; orderDate: string; expectedDate: string | null;
  total: string; receivedAt: string | null;
  supplier: { name: string; nameAr: string | null };
  branch: { name: string; nameAr: string | null };
  _count: { lines: number };
};

type OrderLine = {
  id: string; itemName: string; itemCode: string | null; quantity: string;
  receivedQuantity: string; unitPrice: string; lineTotal: string; productId: string | null;
};

type OrderDetail = {
  id: string; number: string; status: string; orderDate: string; expectedDate: string | null;
  reference: string | null; notes: string | null; total: string; vatAmount: string;
  supplier: { name: string; nameAr: string | null; vatNumber: string | null };
  branch: { name: string; nameAr: string | null };
  lines: OrderLine[];
};

const STATUS: Record<string, string> = {
  DRAFT: "مسودة",
  APPROVED: "معتمدة",
  PARTIALLY_RECEIVED: "استلام جزئي",
  RECEIVED: "استلام كامل",
  CANCELLED: "ملغية",
};

function attemptKey() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return `purchase-receive-${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export default function PurchaseOrdersPage() {
  const [items, setItems] = useState<OrderListItem[]>([]);
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [receiveQty, setReceiveQty] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<{ text: string; href?: string; label?: string } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/purchases/orders");
    setItems((await res.json()).purchaseOrders ?? []);
  }, []);

  useEffect(() => { load(); }, [load]);

  async function openDetail(id: string) {
    setError("");
    const res = await fetch(`/api/purchases/orders/${id}`);
    if (!res.ok) return setError("تعذّر تحميل أمر الشراء");
    const d = (await res.json()).purchaseOrder as OrderDetail;
    setDetail(d);
    const next: Record<string, string> = {};
    for (const line of d.lines) {
      const remaining = Number(line.quantity) - Number(line.receivedQuantity);
      if (remaining > 0.0001) next[line.id] = String(remaining);
    }
    setReceiveQty(next);
  }

  async function changeStatus(id: string, status: "APPROVED" | "CANCELLED") {
    setBusy(id + status); setError("");
    const res = await fetch(`/api/purchases/orders/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (!res.ok) setError(data.error ?? "تعذّر تغيير الحالة");
    else {
      setNotice({ text: status === "APPROVED" ? "تم اعتماد الأمر — يمكن استلام المخزون" : "تم إلغاء الأمر" });
      await load(); if (detail?.id === id) await openDetail(id);
    }
    setBusy("");
  }

  async function receive(id: string) {
    setBusy(id + "receive"); setError("");
    const quantities: Record<string, number> = {};
    for (const line of detail?.lines ?? []) {
      const q = Number(receiveQty[line.id]);
      if (Number.isFinite(q) && q > 0) quantities[line.id] = q;
    }
    if (Object.keys(quantities).length === 0) {
      setBusy(""); return setError("أدخل كمية مستلمة واحدة على الأقل");
    }
    const res = await fetch(`/api/purchases/orders/${id}/receive`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ quantities, idempotencyKey: attemptKey() }),
    });
    const data = await res.json();
    if (!res.ok) setError(data.error ?? "تعذّر تسجيل الاستلام");
    else {
      setNotice({ text: data.replayed ? "هذا الاستلام مسجّل مسبقاً" : `تم استلام ${data.receivedLines} صنفاً · ${STATUS[data.status] ?? data.status} · ${data.stockMovements} حركة مخزون` });
      await load(); await openDetail(id);
    }
    setBusy("");
  }

  const count = (s: string) => items.filter((o) => o.status === s).length;

  return (
    <div className="space-y-6">
      <PageHeading
        title="أوامر الشراء"
        subtitle="الاعتماد ثم الاستلام الجزئي أو الكامل؛ الاستلام وحده يزيد المخزون ويسجّل حركة PURCHASE."
        action={<button className="btn-primary" onClick={() => { setShowForm((v) => !v); setNotice(null); }}>{showForm ? "إخفاء النموذج" : "+ أمر شراء جديد"}</button>}
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile label="الكل" value={items.length} />
        <StatTile label="مسودات" value={count("DRAFT")} />
        <StatTile label="معتمدة" value={count("APPROVED")} accent />
        <StatTile label="استلام جزئي" value={count("PARTIALLY_RECEIVED")} />
        <StatTile label="مكتملة" value={count("RECEIVED")} />
      </div>
      {error && <p className="rounded-xl bg-danger-50 px-4 py-3 text-sm font-bold text-danger-700">{error}</p>}
      {notice && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success-200 bg-success-50 px-4 py-3 text-sm text-success-800">
          <span className="font-bold">✅ {notice.text}</span>
          <div className="flex items-center gap-3">
            {notice.href && <Link className="font-bold underline" href={notice.href}>{notice.label}</Link>}
            <button onClick={() => setNotice(null)} className="text-success-600">✕</button>
          </div>
        </div>
      )}

      {showForm && (
        <section className="card !p-6">
          <h2 className="mb-5 text-lg font-extrabold text-slate-800">أمر شراء جديد</h2>
          <DocumentForm kind="purchase-order" onCreated={(id, number) => {
            setNotice({ text: `تم إنشاء أمر الشراء ${number} — اعتمده قبل الاستلام` });
            setShowForm(false);
            load(); openDetail(id);
          }} />
        </section>
      )}

      <section className="card overflow-x-auto !p-0">
        {items.length === 0 ? <EmptyState title="لا توجد أوامر شراء" hint="ابدأ بإضافة مورد ثم أنشئ أمر شراء." /> : (
          <table className="w-full min-w-[900px] text-sm">
            <thead className="border-b bg-slate-50 text-[11px] font-bold text-slate-500">
              <tr>
                <th className="p-3 text-right">الرقم</th><th className="p-3 text-right">المورد</th>
                <th className="p-3 text-right">الفرع</th><th className="p-3 text-right">التاريخ</th>
                <th className="p-3 text-center">الحالة</th><th className="p-3 text-left">الإجمالي</th>
                <th className="p-3 text-left">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {items.map((o) => (
                <tr key={o.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60">
                  <td className="p-3 font-mono font-bold" dir="ltr">{o.number}</td>
                  <td className="p-3 font-bold">{o.supplier?.nameAr || o.supplier?.name || "—"}</td>
                  <td className="p-3">{o.branch?.nameAr || o.branch?.name || "—"}</td>
                  <td className="p-3">{formatDateAr(o.orderDate)}</td>
                  <td className="p-3 text-center">{STATUS[o.status] ?? o.status}</td>
                  <td className="p-3 text-left font-mono" dir="ltr">{formatCurrency(Number(o.total))}</td>
                  <td className="p-3 text-left"><button className="font-bold text-brass-700 underline" onClick={() => openDetail(o.id)}>تفاصيل</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {detail && (
        <section className="card !p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-extrabold text-slate-800">أمر الشراء {detail.number}</h2>
              <p className="text-xs text-slate-500">{detail.supplier?.nameAr || detail.supplier?.name} · {detail.branch?.nameAr || detail.branch?.name} · {formatDateAr(detail.orderDate)}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {detail.status === "DRAFT" && <button className="btn-primary" disabled={Boolean(busy)} onClick={() => changeStatus(detail.id, "APPROVED")}>{busy === detail.id + "APPROVED" ? "…" : "اعتماد"}</button>}
              {(detail.status === "DRAFT" || detail.status === "APPROVED") && <button className="btn border border-danger-200 text-danger-700" disabled={Boolean(busy)} onClick={() => changeStatus(detail.id, "CANCELLED")}>إلغاء</button>}
              {(detail.status === "APPROVED" || detail.status === "PARTIALLY_RECEIVED") && <button className="btn-primary" disabled={Boolean(busy)} onClick={() => receive(detail.id)}>{busy === detail.id + "receive" ? "…" : "تسجيل الاستلام"}</button>}
            </div>
          </div>

          <div className="overflow-x-auto border border-ink-900/15">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-ink-900 text-[11px] font-bold text-paper-50">
                <tr><th className="p-2 text-right">الصنف</th><th className="p-2 text-center">الطلب</th><th className="p-2 text-center">المستلم</th><th className="p-2 text-center">الكمية المستلمة الآن</th><th className="p-2 text-left">القيمة</th></tr>
              </thead>
              <tbody>
                {detail.lines.map((line) => {
                  const remaining = Number(line.quantity) - Number(line.receivedQuantity);
                  return (
                    <tr key={line.id} className="border-t border-ink-900/10">
                      <td className="p-2 font-bold">{line.itemName}</td>
                      <td className="p-2 text-center font-mono" dir="ltr">{line.quantity}</td>
                      <td className="p-2 text-center font-mono" dir="ltr">{line.receivedQuantity}</td>
                      <td className="p-2 text-center">
                        {remaining > 0.0001 && (detail.status === "APPROVED" || detail.status === "PARTIALLY_RECEIVED") ? (
                          <input className="input !w-24 text-center" type="number" min="0" max={remaining} step="0.01" dir="ltr"
                            value={receiveQty[line.id] ?? String(remaining)}
                            onChange={(e) => setReceiveQty({ ...receiveQty, [line.id]: e.target.value })} />
                        ) : <span className="font-mono">—</span>}
                      </td>
                      <td className="p-2 text-left font-mono" dir="ltr">{formatCurrency(Number(line.lineTotal))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex items-center justify-between border-t pt-4">
            <span className="text-sm text-slate-500">ضريبة: <span className="font-mono" dir="ltr">{formatCurrency(Number(detail.vatAmount))}</span></span>
            <span className="font-bold">الإجمالي: <span className="font-mono" dir="ltr">{formatCurrency(Number(detail.total))}</span></span>
          </div>
        </section>
      )}
    </div>
  );
}
