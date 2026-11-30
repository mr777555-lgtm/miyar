"use client";

import { useCallback, useEffect, useState } from "react";
import { EmptyState, PageHeading, StatTile } from "@/components/ui/Primitives";
import { formatCurrency, formatDateAr } from "@/lib/utils";

type InvoiceListItem = {
  id: string; number: string; status: string; invoiceDate: string;
  total: number; balance: number; supplier: { name: string; nameAr: string | null };
  purchaseOrderNumber: string;
};

type InvoiceLine = {
  id: string; purchaseOrderLineId: string; lineNumber: number; itemName: string;
  quantity: number; unitPrice: number; taxAmount: number; lineTotal: number;
};

type InvoiceDetail = InvoiceListItem & {
  dueDate: string | null; supplierReference: string | null; notes: string | null;
  subtotal: number; discountAmount: number; vatRate: number; vatAmount: number;
  paidAmount: number; lines: InvoiceLine[];
  journals: Array<{
    entryNumber: string; date: string; description: string;
    lines: Array<{ accountCode: string; accountName: string; debit: number; credit: number }>;
  }>;
  paymentVoucher: { number: string; amount: number; status: string; date: string } | null;
};

type OrderListItem = {
  id: string; number: string; status: string;
  supplier: { name: string; nameAr: string | null };
};

type OrderLine = {
  id: string; itemName: string; quantity: string; receivedQuantity: string;
  invoicedQuantity: string; unitPrice: string; taxRate: string;
};

type PaymentAccount = { id: string; code: string; name: string; nameAr: string | null; kinds: string[] };

const STATUS: Record<string, string> = { POSTED: "مرحّلة", CANCELLED: "ملغاة" };
const ORDER_STATUS: Record<string, string> = {
  APPROVED: "معتمدة", PARTIALLY_RECEIVED: "استلام جزئي", RECEIVED: "استلام كامل",
};

function attemptKey(prefix: string) {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return `${prefix}-${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

export default function SupplierInvoicesPage() {
  const [invoices, setInvoices] = useState<InvoiceListItem[]>([]);
  const [orders, setOrders] = useState<OrderListItem[]>([]);
  const [accounts, setAccounts] = useState<PaymentAccount[]>([]);
  const [detail, setDetail] = useState<InvoiceDetail | null>(null);
  const [orderId, setOrderId] = useState("");
  const [orderLines, setOrderLines] = useState<OrderLine[]>([]);
  const [invoiceQty, setInvoiceQty] = useState<Record<string, string>>({});
  const [invoiceDate, setInvoiceDate] = useState(today());
  const [supplierReference, setSupplierReference] = useState("");
  const [payAccountId, setPayAccountId] = useState("");
  const [payAmount, setPayAmount] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    const [invRes, ordRes, accRes] = await Promise.all([
      fetch("/api/purchases/invoices"),
      fetch("/api/purchases/orders"),
      fetch("/api/purchases/payment-accounts"),
    ]);
    const [invData, ordData, accData] = await Promise.all([
      invRes.json(), ordRes.json(), accRes.json(),
    ]);
    setInvoices(invData.supplierInvoices ?? []);
    setOrders((ordData.purchaseOrders ?? []).filter((o: OrderListItem) => ORDER_STATUS[o.status]));
    setAccounts(accData.accounts ?? []);
  }, []);

  useEffect(() => { load(); }, [load]);

  async function openDetail(id: string) {
    setError("");
    const res = await fetch(`/api/purchases/invoices/${id}`);
    if (!res.ok) return setError("تعذّر تحميل فاتورة المورد");
    const data = (await res.json()).supplierInvoice as InvoiceDetail;
    setDetail(data);
    setPayAmount(String(data.balance));
    const account = accounts.find((a) => a.kinds.includes("CASH")) ?? accounts[0];
    if (account) setPayAccountId(account.id);
  }

  async function selectOrder(id: string) {
    setOrderId(id); setOrderLines([]); setInvoiceQty({}); setError("");
    if (!id) return;
    const res = await fetch(`/api/purchases/orders/${id}`);
    if (!res.ok) return setError("تعذّر تحميل أمر الشراء");
    const order = (await res.json()).purchaseOrder;
    setOrderLines(order.lines ?? []);
    const next: Record<string, string> = {};
    for (const line of order.lines ?? []) {
      const available = Number(line.receivedQuantity) - Number(line.invoicedQuantity);
      if (available > 0.0001) next[line.id] = String(available);
    }
    setInvoiceQty(next);
  }

  async function createInvoice() {
    const lines = Object.entries(invoiceQty)
      .map(([purchaseOrderLineId, value]) => ({ purchaseOrderLineId, quantity: Number(value) }))
      .filter((line) => Number.isFinite(line.quantity) && line.quantity > 0);
    if (!orderId || lines.length === 0) return setError("اختر أمراً وأدخل كمية واحدة قابلة للفوترة");
    setBusy("create"); setError("");
    const res = await fetch("/api/purchases/invoices", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        purchaseOrderId: orderId, invoiceDate, lines,
        supplierReference: supplierReference.trim() || null,
        idempotencyKey: attemptKey("supplier-invoice"),
      }),
    });
    const data = await res.json();
    if (!res.ok) setError(data.error ?? "تعذّر إنشاء الفاتورة");
    else {
      setNotice(`تم إنشاء الفاتورة ${data.number} بقيد ${data.journalEntryNumber}`);
      setOrderId(""); setOrderLines([]); setInvoiceQty({}); setSupplierReference("");
      await load(); await openDetail(data.supplierInvoiceId);
    }
    setBusy("");
  }

  async function pay() {
    if (!detail || !payAccountId) return setError("اختر حساب الصرف");
    const amount = Number(payAmount);
    if (!(amount > 0)) return setError("مبلغ الدفع يجب أن يكون أكبر من صفر");
    const account = accounts.find((a) => a.id === payAccountId);
    const kind = account?.kinds.includes("CASH") ? "CASH" : "BANK";
    setBusy("pay"); setError("");
    const res = await fetch(`/api/purchases/invoices/${detail.id}/pay`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        date: today(), accountId: payAccountId, accountKind: kind,
        method: kind === "BANK" ? "BANK_TRANSFER" : "CASH", amount,
        idempotencyKey: attemptKey("supplier-pay"),
      }),
    });
    const data = await res.json();
    if (!res.ok) setError(data.error ?? "تعذّر تسجيل الدفع");
    else {
      setNotice(`تم سداد ${formatCurrency(amount)} بسند ${data.number}${data.replayed ? " (مسجّل مسبقاً)" : ""}`);
      await load(); await openDetail(detail.id);
    }
    setBusy("");
  }

  async function cancel() {
    if (!detail) return;
    setBusy("cancel"); setError("");
    const res = await fetch(`/api/purchases/invoices/${detail.id}/cancel`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason: "إلغاء من واجهة فواتير الموردين", idempotencyKey: attemptKey("supplier-cancel") }),
    });
    const data = await res.json();
    if (!res.ok) setError(data.error ?? "تعذّر إلغاء الفاتورة");
    else {
      setNotice(`أُلغيت بعكس محاسبي ${data.reversalEntryNumber}${data.paymentCancelled ? " مع عكس سند الدفع" : ""}`);
      await load(); await openDetail(detail.id);
    }
    setBusy("");
  }

  const posted = invoices.filter((invoice) => invoice.status === "POSTED").length;

  return (
    <div className="space-y-6">
      <PageHeading
        title="فواتير الموردين"
        subtitle="تُنشأ من الكميات المستلمة فقط؛ القيد يُسجَّل الالتزام ولا يغيّر المخزون. الذمم مشتقة من الفواتير مطروحاً منها سندات الدفع."
      />
      <div className="grid grid-cols-3 gap-3">
        <StatTile label="الكل" value={invoices.length} />
        <StatTile label="مرحّلة" value={posted} accent />
        <StatTile label="ملغاة" value={invoices.length - posted} />
      </div>
      {error && <p className="rounded-xl bg-danger-50 px-4 py-3 text-sm font-bold text-danger-700">{error}</p>}
      {notice && (
        <div className="flex items-center justify-between rounded-xl border border-success-200 bg-success-50 px-4 py-3 text-sm font-bold text-success-800">
          <span>✅ {notice}</span><button onClick={() => setNotice("")} className="text-success-600">✕</button>
        </div>
      )}

      <section className="card !p-6">
        <h2 className="mb-4 text-lg font-extrabold text-slate-800">فاتورة مورد جديدة</h2>
        <div className="grid gap-3 md:grid-cols-3">
          <label className="block">
            <span className="label">أمر الشراء</span>
            <select className="input" dir="rtl" value={orderId} onChange={(e) => selectOrder(e.target.value)}>
              <option value="">— اختر أمراً معتمداً —</option>
              {orders.map((order) => (
                <option key={order.id} value={order.id} dir="ltr">
                  {order.number} — {order.supplier.nameAr || order.supplier.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label">تاريخ الفاتورة</span>
            <input className="input" type="date" dir="ltr" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
          </label>
          <label className="block">
            <span className="label">رقم فاتورة المورد (اختياري)</span>
            <input className="input" value={supplierReference} onChange={(e) => setSupplierReference(e.target.value)} />
          </label>
        </div>
        {orderLines.length > 0 && (
          <div className="mt-4 overflow-x-auto border border-ink-900/15">
            <table className="w-full min-w-[680px] text-sm">
              <thead className="bg-ink-900 text-[11px] font-bold text-paper-50">
                <tr>
                  <th className="p-2 text-right">الصنف</th><th className="p-2 text-center">مستلم</th>
                  <th className="p-2 text-center">مفوتر</th><th className="p-2 text-center">المتبقي للفوترة</th>
                  <th className="p-2 text-left">سعر الوحدة</th>
                </tr>
              </thead>
              <tbody>
                {orderLines.map((line) => {
                  const available = Number(line.receivedQuantity) - Number(line.invoicedQuantity);
                  return (
                    <tr key={line.id} className="border-t border-ink-900/10">
                      <td className="p-2 font-bold">{line.itemName}</td>
                      <td className="p-2 text-center font-mono" dir="ltr">{line.receivedQuantity}</td>
                      <td className="p-2 text-center font-mono" dir="ltr">{line.invoicedQuantity}</td>
                      <td className="p-2 text-center font-mono" dir="ltr">{available}</td>
                      <td className="p-2 text-left font-mono" dir="ltr">
                        {available > 0.0001 ? (
                          <input
                            className="input !w-24 text-center" type="number" min="0" max={available} step="0.01" dir="ltr"
                            value={invoiceQty[line.id] ?? ""} onChange={(e) => setInvoiceQty({ ...invoiceQty, [line.id]: e.target.value })}
                          />
                        ) : <span>—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <button className="btn-primary mt-4" disabled={busy === "create"} onClick={createInvoice}>
          {busy === "create" ? "…" : "إنشاء الفاتورة والقيد"}
        </button>
      </section>

      <section className="card overflow-x-auto !p-0">
        {invoices.length === 0 ? <EmptyState title="لا توجد فواتير مورد" hint="استلم المخزون أولاً ثم أنشئ الفاتورة من الكميات المستلمة." /> : (
          <table className="w-full min-w-[820px] text-sm">
            <thead className="border-b bg-slate-50 text-[11px] font-bold text-slate-500">
              <tr>
                <th className="p-3 text-right">الرقم</th><th className="p-3 text-right">المورد</th>
                <th className="p-3 text-right">أمر الشراء</th><th className="p-3 text-right">التاريخ</th>
                <th className="p-3 text-center">الحالة</th><th className="p-3 text-left">الإجمالي</th>
                <th className="p-3 text-left">المستحق</th><th className="p-3 text-left">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((invoice) => (
                <tr key={invoice.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60">
                  <td className="p-3 font-mono font-bold" dir="ltr">{invoice.number}</td>
                  <td className="p-3 font-bold">{invoice.supplier?.nameAr || invoice.supplier?.name || "—"}</td>
                  <td className="p-3 font-mono" dir="ltr">{invoice.purchaseOrderNumber}</td>
                  <td className="p-3">{formatDateAr(invoice.invoiceDate)}</td>
                  <td className="p-3 text-center">{STATUS[invoice.status] ?? invoice.status}</td>
                  <td className="p-3 text-left font-mono" dir="ltr">{formatCurrency(Number(invoice.total))}</td>
                  <td className="p-3 text-left font-mono font-bold" dir="ltr">{formatCurrency(Number(invoice.balance))}</td>
                  <td className="p-3 text-left"><button className="font-bold text-brass-700 underline" onClick={() => openDetail(invoice.id)}>تفاصيل</button></td>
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
              <h2 className="text-lg font-extrabold text-slate-800">الفاتورة {detail.number}</h2>
              <p className="text-xs text-slate-500">
                {detail.supplier?.nameAr || detail.supplier?.name} · {formatDateAr(detail.invoiceDate)} · {STATUS[detail.status] ?? detail.status}
              </p>
            </div>
            {detail.status === "POSTED" && (
              <button className="btn border border-danger-200 text-danger-700" disabled={Boolean(busy)} onClick={cancel}>
                {busy === "cancel" ? "…" : "إلغاء بقيد عكسي"}
              </button>
            )}
          </div>

          <div className="overflow-x-auto border border-ink-900/15">
            <table className="w-full min-w-[680px] text-sm">
              <thead className="bg-ink-900 text-[11px] font-bold text-paper-50">
                <tr><th className="p-2 text-right">الصنف</th><th className="p-2 text-center">الكمية</th><th className="p-2 text-left">السعر</th><th className="p-2 text-left">الضريبة</th><th className="p-2 text-left">الإجمالي</th></tr>
              </thead>
              <tbody>
                {detail.lines.map((line) => (
                  <tr key={line.id} className="border-t border-ink-900/10">
                    <td className="p-2 font-bold">{line.itemName}</td>
                    <td className="p-2 text-center font-mono" dir="ltr">{line.quantity}</td>
                    <td className="p-2 text-left font-mono" dir="ltr">{formatCurrency(line.unitPrice)}</td>
                    <td className="p-2 text-left font-mono" dir="ltr">{formatCurrency(line.taxAmount)}</td>
                    <td className="p-2 text-left font-mono" dir="ltr">{formatCurrency(line.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-sm">
            <span>المستحق: <span className="font-mono font-bold" dir="ltr">{formatCurrency(detail.balance)}</span></span>
            <span>المدفوع: <span className="font-mono" dir="ltr">{formatCurrency(detail.paidAmount)}</span></span>
            <span>الإجمالي: <span className="font-mono" dir="ltr">{formatCurrency(detail.total)}</span></span>
          </div>

          {detail.journals.length > 0 && (
            <div className="mt-5">
              <h3 className="mb-2 text-sm font-extrabold">القيود المحاسبية</h3>
              {detail.journals.map((journal) => (
                <div key={journal.entryNumber} className="mb-3 border border-ink-900/15 p-3 text-xs">
                  <p className="mb-2 font-bold">{journal.entryNumber} · {formatDateAr(journal.date)} · {journal.description}</p>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[520px] font-mono" dir="ltr">
                      <thead className="text-slate-500"><tr><th className="text-left">Code</th><th className="text-right">Debit</th><th className="text-right">Credit</th></tr></thead>
                      <tbody>
                        {journal.lines.map((line, index) => (
                          <tr key={index} className="border-t border-slate-100">
                            <td className="py-1 text-left">{line.accountCode} — {line.accountName}</td>
                            <td className="py-1 text-right">{line.debit.toFixed(2)}</td>
                            <td className="py-1 text-right">{line.credit.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}

          {detail.status === "POSTED" && detail.balance > 0 && !detail.paymentVoucher && (
            <div className="mt-5 border-t pt-5">
              <h3 className="mb-3 text-sm font-extrabold">سداد الفاتورة — سند صرف واحد</h3>
              <div className="grid gap-3 md:grid-cols-3">
                <label className="block">
                  <span className="label">حساب الصرف</span>
                  <select className="input" value={payAccountId} onChange={(e) => setPayAccountId(e.target.value)}>
                    <option value="">— اختر —</option>
                    {accounts.map((account) => (
                      <option key={account.id} value={account.id} dir="ltr">
                        {account.code} — {account.nameAr || account.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="label">المبلغ</span>
                  <input className="input" type="number" min="0" step="0.01" dir="ltr" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
                </label>
                <div className="flex items-end"><button className="btn-primary" disabled={Boolean(busy)} onClick={pay}>{busy === "pay" ? "…" : "تسجيل السند"}</button></div>
              </div>
            </div>
          )}
          {detail.paymentVoucher && (
            <p className="mt-4 text-sm">سند الدفع: <span className="font-mono" dir="ltr">{detail.paymentVoucher.number}</span> · {formatCurrency(detail.paymentVoucher.amount)} · {STATUS[detail.paymentVoucher.status] ?? detail.paymentVoucher.status}</p>
          )}
        </section>
      )}
    </div>
  );
}
