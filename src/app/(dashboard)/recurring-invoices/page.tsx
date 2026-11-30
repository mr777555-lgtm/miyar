"use client";

import { useCallback, useEffect, useState } from "react";
import { EmptyState, PageHeading, StatTile } from "@/components/ui/Primitives";
import { formatCurrency, formatDateAr } from "@/lib/utils";

type Line = {
  id?: string;
  productId?: string | null;
  name: string;
  code?: string | null;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  taxRate: number;
};

type Run = {
  id: string;
  templateId: string;
  scheduledFor: string;
  status: string;
  invoiceNumber: string | null;
  rejectionReason: string | null;
  requestedBy: string | null;
  approvedBy: string | null;
};

type Template = {
  id: string;
  name: string;
  customerId: string;
  customerName: string;
  type: string;
  paymentMethod: string;
  frequency: string;
  intervalCount: number;
  nextIssueDate: string;
  endDate: string | null;
  maxOccurrences: number | null;
  occurrences: number;
  status: string;
  approvalStatus: string;
  due: boolean;
  approvedBy: string | null;
  rejectionReason: string | null;
  pricesIncludeVat: boolean;
  notes: string | null;
  lines: Line[];
  runs: Run[];
};

type Customer = { id: string; name: string; nameAr: string | null; vatNumber: string | null };
type Product = {
  id: string; name: string; nameAr: string | null; sku: string | null;
  salePrice: number | string; vatRate: number | string; vatIncluded: boolean;
};

const FREQUENCY: Record<string, string> = {
  WEEKLY: "أسبوعي", MONTHLY: "شهري", QUARTERLY: "ربع سنوي", YEARLY: "سنوي",
};
const STATUS: Record<string, string> = {
  DRAFT: "مسودة", ACTIVE: "نشط", PAUSED: "موقوف", COMPLETED: "مكتمل", CANCELLED: "ملغى",
};
const APPROVAL: Record<string, string> = {
  PENDING: "بانتظار الاعتماد", APPROVED: "معتمد", REJECTED: "مرفوض",
};
const RUN_STATUS: Record<string, string> = {
  PENDING_APPROVAL: "بانتظار اعتماد الإصدار", GENERATED: "أُصدرت", REJECTED: "مرفوض", FAILED: "فشل",
};
const PAYMENT: Record<string, string> = {
  CASH: "نقد", CARD: "بطاقة", BANK_TRANSFER: "تحويل بنكي", APPLE_PAY: "Apple Pay", OTHER: "أخرى",
};

function attemptKey(prefix: string) {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return `${prefix}-${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function blankLine(): Line {
  return { productId: null, name: "", code: null, quantity: 1, unitPrice: 0, discountAmount: 0, taxRate: 0.15 };
}

export default function RecurringInvoicesPage() {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({
    name: "", customerId: "", type: "SIMPLIFIED", paymentMethod: "CASH",
    frequency: "MONTHLY", intervalCount: 1, nextIssueDate: today(), endDate: "",
    maxOccurrences: "", pricesIncludeVat: false, notes: "",
  });
  const [lines, setLines] = useState<Line[]>([blankLine()]);

  const load = useCallback(async () => {
    const [templateRes, runRes, customerRes, productRes] = await Promise.all([
      fetch("/api/recurring-invoices?limit=100"),
      fetch("/api/recurring-invoices/runs?limit=100"),
      fetch("/api/customers"),
      fetch("/api/products?limit=200"),
    ]);
    const [templateData, runData, customerData, productData] = await Promise.all([
      templateRes.json(), runRes.json(), customerRes.json(), productRes.json(),
    ]);
    if (!templateRes.ok) return setError(templateData.error ?? "تعذّر تحميل القوالب");
    setTemplates(templateData.templates ?? []);
    setRuns(runData.runs ?? []);
    setCustomers(customerData.customers ?? []);
    setProducts(productData.products ?? []);
    if (!form.customerId && customerData.customers?.length) {
      setForm((current) => ({ ...current, customerId: customerData.customers[0].id }));
    }
  }, [form.customerId]);

  useEffect(() => { load(); }, [load]);

  async function post(url: string, body: unknown) {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? "تعذّر تنفيذ الطلب");
    return data;
  }

  async function createTemplate() {
    setBusy("create"); setError(""); setNotice("");
    try {
      const data = await post("/api/recurring-invoices", {
        ...form,
        intervalCount: Number(form.intervalCount),
        maxOccurrences: form.maxOccurrences ? Number(form.maxOccurrences) : null,
        endDate: form.endDate || null,
        lines: lines.map((line) => ({
          productId: line.productId || null,
          name: line.name,
          code: line.code,
          quantity: Number(line.quantity),
          unitPrice: Number(line.unitPrice),
          discountAmount: Number(line.discountAmount),
          taxRate: Number(line.taxRate),
        })),
        idempotencyKey: attemptKey("recurring-template"),
      });
      setNotice(`أُنشئ القالب «${data.name}» — يحتاج اعتماداً قبل أول إصدار`);
      setForm((current) => ({ ...current, name: "", notes: "" }));
      setLines([blankLine()]);
      await load();
      setSelectedId(data.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر إنشاء القالب");
    }
    setBusy("");
  }

  async function templateAction(id: string, action: "APPROVE" | "REJECT" | "PAUSED" | "ACTIVE" | "CANCELLED") {
    setBusy(`${id}:${action}`); setError(""); setNotice("");
    try {
      if (action === "APPROVE" || action === "REJECT") {
        const reason = action === "REJECT" ? window.prompt("سبب الرفض:") ?? "" : undefined;
        const data = await post(`/api/recurring-invoices/${id}/approval`, {
          action, reason, idempotencyKey: attemptKey("recurring-approval"),
        });
        setNotice(action === "APPROVE" ? `اعتمد القالب ${data.name}` : "رُفض الاعتماد");
      } else {
        const data = await post(`/api/recurring-invoices/${id}/status`, {
          action, idempotencyKey: attemptKey("recurring-status"),
        });
        setNotice(`حالة القالب: ${STATUS[data.status] ?? data.status}`);
      }
      await load();
      setSelectedId(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر تنفيذ الإجراء");
    }
    setBusy("");
  }

  async function requestRun(id: string) {
    setBusy(`${id}:run`); setError(""); setNotice("");
    try {
      const data = await post(`/api/recurring-invoices/${id}/run`, {
        idempotencyKey: attemptKey("recurring-run"),
      });
      setNotice(data.replayed ? "طلب الإصدار مسجّل وينتظر الاعتماد" : "أُنشئ طلب إصدار ينتظر الاعتماد");
      await load(); setSelectedId(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر طلب الإصدار");
    }
    setBusy("");
  }

  async function runAction(runId: string, action: "APPROVE" | "REJECT") {
    setBusy(`${runId}:${action}`); setError(""); setNotice("");
    try {
      const reason = action === "REJECT" ? window.prompt("سبب رفض الإصدار:") ?? "" : undefined;
      const data = await post(`/api/recurring-invoices/runs/${runId}/approval`, {
        action, reason, idempotencyKey: attemptKey("recurring-run-approval"),
      });
      setNotice(action === "APPROVE"
        ? `أُصدرت الفاتورة ${data.invoiceNumber} بقيد محاسبي وحركة مخزون`
        : "رُفض طلب الإصدار ويمكن إعادة طلبه بعد المعالجة");
      await load();
      const templateId = templates.find((item) => item.runs.some((run) => run.id === runId))?.id;
      if (templateId) setSelectedId(templateId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر اعتماد الإصدار");
    }
    setBusy("");
  }

  const active = templates.filter((item) => item.status === "ACTIVE").length;
  const pendingTemplates = templates.filter((item) => item.approvalStatus === "PENDING").length;
  const pendingRuns = runs.filter((run) => run.status === "PENDING_APPROVAL").length;
  const due = templates.filter((item) => item.due).length;
  const selected = templates.find((item) => item.id === selectedId) ?? null;

  return (
    <div className="space-y-6">
      <PageHeading
        title="الفواتير المتكررة"
        subtitle="قالب معتمد مسبقاً + طلب إصدار معتمد لكل موعد. لا تُصدر أي فاتورة إلا بعد اعتماد صريح من مستخدم آخر، عبر نواة ZATCA نفسها."
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="نشطة" value={active} accent />
        <StatTile label="بانتظار اعتماد القالب" value={pendingTemplates} />
        <StatTile label="مستحقة" value={due} />
        <StatTile label="طلبات بانتظار الإصدار" value={pendingRuns} />
      </div>
      {error && <p className="rounded-xl bg-danger-50 px-4 py-3 text-sm font-bold text-danger-700">{error}</p>}
      {notice && (
        <div className="flex items-center justify-between rounded-xl border border-success-200 bg-success-50 px-4 py-3 text-sm font-bold text-success-800">
          <span>✅ {notice}</span><button onClick={() => setNotice("")} className="text-success-600">✕</button>
        </div>
      )}

      <section className="card !p-6">
        <h2 className="mb-4 text-lg font-extrabold text-slate-800">قالب جديد</h2>
        <div className="grid gap-3 md:grid-cols-4">
          <label className="block md:col-span-2">
            <span className="label">اسم القالب</span>
            <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label className="block">
            <span className="label">العميل</span>
            <select className="input" value={form.customerId} onChange={(e) => setForm({ ...form, customerId: e.target.value })}>
              <option value="">— اختر عميلاً —</option>
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id}>{customer.nameAr || customer.name}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label">نوع الفاتورة</span>
            <select className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              <option value="SIMPLIFIED">مبسّطة (B2C)</option>
              <option value="STANDARD">ضريبية (B2B)</option>
            </select>
          </label>
          <label className="block">
            <span className="label">الدورية</span>
            <select className="input" value={form.frequency} onChange={(e) => setForm({ ...form, frequency: e.target.value })}>
              {Object.entries(FREQUENCY).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="label">كل عدد</span>
            <input className="input" type="number" min="1" max="12" dir="ltr" value={form.intervalCount} onChange={(e) => setForm({ ...form, intervalCount: Number(e.target.value) })} />
          </label>
          <label className="block">
            <span className="label">أول استحقاق</span>
            <input className="input" type="date" dir="ltr" value={form.nextIssueDate} onChange={(e) => setForm({ ...form, nextIssueDate: e.target.value })} />
          </label>
          <label className="block">
            <span className="label">آخر استحقاق (اختياري)</span>
            <input className="input" type="date" dir="ltr" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
          </label>
          <label className="block">
            <span className="label">وسيلة الدفع</span>
            <select className="input" value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}>
              {Object.entries(PAYMENT).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="label">الحد الأقصى للفواتير</span>
            <input className="input" type="number" min="1" max="240" dir="ltr" value={form.maxOccurrences} onChange={(e) => setForm({ ...form, maxOccurrences: e.target.value })} />
          </label>
          <label className="mt-6 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.pricesIncludeVat} onChange={(e) => setForm({ ...form, pricesIncludeVat: e.target.checked })} />
            الأسعار شاملة الضريبة
          </label>
        </div>

        <div className="mt-5 overflow-x-auto border border-ink-900/15">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-ink-900 text-[11px] font-bold text-paper-50">
              <tr>
                <th className="p-2 text-right">الصنف</th><th className="p-2 text-right">المنتج</th>
                <th className="p-2 text-center">الكمية</th><th className="p-2 text-left">السعر</th>
                <th className="p-2 text-left">الخصم</th><th className="p-2 text-left">الضريبة</th><th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {lines.map((line, index) => (
                <tr key={index} className="border-t border-ink-900/10">
                  <td className="p-2"><input className="input" value={line.name} onChange={(e) => setLines(lines.map((l, i) => i === index ? { ...l, name: e.target.value } : l))} /></td>
                  <td className="p-2">
                    <select
                      className="input" dir="rtl" value={line.productId ?? ""}
                      onChange={(e) => {
                        const product = products.find((item) => item.id === e.target.value);
                        setLines(lines.map((l, i) => i === index ? {
                          ...l,
                          productId: e.target.value || null,
                          name: product ? product.nameAr || product.name : l.name,
                          code: product?.sku ?? null,
                          unitPrice: product ? Number(product.salePrice) : l.unitPrice,
                          taxRate: product ? Number(product.vatRate) : l.taxRate,
                        } : l));
                      }}
                    >
                      <option value="">— صنف حر —</option>
                      {products.map((product) => (
                        <option key={product.id} value={product.id}>{product.nameAr || product.name}</option>
                      ))}
                    </select>
                  </td>
                  <td className="p-2"><input className="input !w-20 text-center" type="number" min="0" step="0.01" dir="ltr" value={line.quantity} onChange={(e) => setLines(lines.map((l, i) => i === index ? { ...l, quantity: Number(e.target.value) } : l))} /></td>
                  <td className="p-2"><input className="input !w-24" type="number" min="0" step="0.01" dir="ltr" value={line.unitPrice} onChange={(e) => setLines(lines.map((l, i) => i === index ? { ...l, unitPrice: Number(e.target.value) } : l))} /></td>
                  <td className="p-2"><input className="input !w-24" type="number" min="0" step="0.01" dir="ltr" value={line.discountAmount} onChange={(e) => setLines(lines.map((l, i) => i === index ? { ...l, discountAmount: Number(e.target.value) } : l))} /></td>
                  <td className="p-2"><input className="input !w-20" type="number" min="0" max="1" step="0.01" dir="ltr" value={line.taxRate} onChange={(e) => setLines(lines.map((l, i) => i === index ? { ...l, taxRate: Number(e.target.value) } : l))} /></td>
                  <td className="p-2 text-left">
                    <button className="text-danger-600" onClick={() => setLines(lines.length === 1 ? [blankLine()] : lines.filter((_, i) => i !== index))}>✕</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex gap-2">
          <button className="btn" onClick={() => setLines([...lines, blankLine()])}>+ صنف</button>
          <button className="btn-primary" disabled={Boolean(busy)} onClick={createTemplate}>{busy === "create" ? "…" : "إنشاء القالب"}</button>
        </div>
      </section>

      <section className="card overflow-x-auto !p-0">
        {templates.length === 0 ? <EmptyState title="لا توجد قوالب" hint="أنشئ قالباً ثم اعتمده قبل طلب أول إصدار." /> : (
          <table className="w-full min-w-[980px] text-sm">
            <thead className="border-b bg-slate-50 text-[11px] font-bold text-slate-500">
              <tr>
                <th className="p-3 text-right">القالب</th><th className="p-3 text-right">العميل</th>
                <th className="p-3 text-right">الدورية</th><th className="p-3 text-right">الاستحقاق</th>
                <th className="p-3 text-center">الحالة</th><th className="p-3 text-center">الاعتماد</th>
                <th className="p-3 text-center">أُصدرت</th><th className="p-3 text-left">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {templates.map((template) => (
                <tr key={template.id} className={`border-b border-slate-100 last:border-0 hover:bg-slate-50/60 ${template.id === selectedId ? "bg-slate-50" : ""}`}>
                  <td className="p-3 font-bold">
                    <button className="text-brass-700 underline" onClick={() => setSelectedId(template.id)}>{template.name}</button>
                  </td>
                  <td className="p-3">{template.customerName}</td>
                  <td className="p-3">{FREQUENCY[template.frequency] ?? template.frequency} · {template.intervalCount}</td>
                  <td className="p-3">{formatDateAr(template.nextIssueDate)}</td>
                  <td className="p-3 text-center">{STATUS[template.status] ?? template.status}</td>
                  <td className="p-3 text-center">{APPROVAL[template.approvalStatus] ?? template.approvalStatus}</td>
                  <td className="p-3 text-center font-mono" dir="ltr">{template.occurrences}{template.maxOccurrences ? `/${template.maxOccurrences}` : ""}</td>
                  <td className="p-3 text-left">
                    <div className="flex flex-wrap justify-end gap-2">
                      {(template.approvalStatus !== "APPROVED" || template.status === "PAUSED") && (
                        <button className="font-bold text-success-700 underline" disabled={Boolean(busy)} onClick={() => templateAction(template.id, "APPROVE")}>اعتماد</button>
                      )}
                      {template.approvalStatus !== "APPROVED" && (
                        <button className="font-bold text-danger-700 underline" disabled={Boolean(busy)} onClick={() => templateAction(template.id, "REJECT")}>رفض</button>
                      )}
                      {template.status === "ACTIVE" && (
                        <button className="font-bold text-slate-600 underline" disabled={Boolean(busy)} onClick={() => templateAction(template.id, "PAUSED")}>إيقاف</button>
                      )}
                      {template.status === "PAUSED" && (
                        <button className="font-bold text-slate-600 underline" disabled={Boolean(busy)} onClick={() => templateAction(template.id, "ACTIVE")}>استئناف</button>
                      )}
                      {template.due && (
                        <button className="font-bold text-brass-700 underline" disabled={Boolean(busy)} onClick={() => requestRun(template.id)}>طلب إصدار</button>
                      )}
                      {!["CANCELLED", "COMPLETED"].includes(template.status) && (
                        <button className="font-bold text-danger-700 underline" disabled={Boolean(busy)} onClick={() => templateAction(template.id, "CANCELLED")}>إلغاء</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {selected && (
        <section className="card !p-6">
          <h2 className="mb-1 text-lg font-extrabold">تفاصيل القالب {selected.name}</h2>
          <p className="mb-4 text-xs text-slate-500">
            {PAYMENT[selected.paymentMethod] ?? selected.paymentMethod} · {selected.pricesIncludeVat ? "أسعار شاملة الضريبة" : "أسعار صافية"} · {selected.notes || "لا ملاحظات"}
          </p>
          <div className="overflow-x-auto border border-ink-900/15">
            <table className="w-full min-w-[620px] text-sm">
              <thead className="bg-ink-900 text-[11px] font-bold text-paper-50">
                <tr><th className="p-2 text-right">الصنف</th><th className="p-2 text-center">الكمية</th><th className="p-2 text-left">السعر</th><th className="p-2 text-left">الضريبة</th><th className="p-2 text-left">الخصم</th></tr>
              </thead>
              <tbody>
                {selected.lines.map((line) => (
                  <tr key={line.id ?? line.name} className="border-t border-ink-900/10">
                    <td className="p-2 font-bold">{line.name}</td>
                    <td className="p-2 text-center font-mono" dir="ltr">{line.quantity}</td>
                    <td className="p-2 text-left font-mono" dir="ltr">{formatCurrency(line.unitPrice)}</td>
                    <td className="p-2 text-left font-mono" dir="ltr">{(line.taxRate * 100).toFixed(0)}%</td>
                    <td className="p-2 text-left font-mono" dir="ltr">{formatCurrency(line.discountAmount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {selected.rejectionReason && <p className="mt-3 text-sm text-danger-700">سبب الرفض: {selected.rejectionReason}</p>}
        </section>
      )}

      <section className="card overflow-x-auto !p-0">
        <h2 className="p-4 text-base font-extrabold">طلبات إصدار الفواتير</h2>
        {runs.length === 0 ? <EmptyState title="لا توجد طلبات" hint="تظهر طلبات الإصدار هنا بعد استحقاق قالب معتمد." /> : (
          <table className="w-full min-w-[820px] text-sm">
            <thead className="border-b bg-slate-50 text-[11px] font-bold text-slate-500">
              <tr>
                <th className="p-3 text-right">الموعد المقرر</th><th className="p-3 text-right">القالب</th>
                <th className="p-3 text-center">الحالة</th><th className="p-3 text-left">الفاتورة</th>
                <th className="p-3 text-right">طلب بواسطة</th><th className="p-3 text-right">اعتمد بواسطة</th><th className="p-3 text-left">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => {
                const template = templates.find((item) => item.id === run.templateId);
                return (
                  <tr key={run.id} className="border-b border-slate-100 last:border-0">
                    <td className="p-3">{formatDateAr(run.scheduledFor)}</td>
                    <td className="p-3 font-bold">{template?.name ?? "—"}</td>
                    <td className="p-3 text-center">{RUN_STATUS[run.status] ?? run.status}</td>
                    <td className="p-3 text-left font-mono" dir="ltr">{run.invoiceNumber ?? "—"}</td>
                    <td className="p-3">{run.requestedBy ?? "—"}</td>
                    <td className="p-3">{run.approvedBy ?? "—"}</td>
                    <td className="p-3 text-left">
                      {run.status === "PENDING_APPROVAL" && (
                        <div className="flex justify-end gap-2">
                          <button className="font-bold text-success-700 underline" disabled={Boolean(busy)} onClick={() => runAction(run.id, "APPROVE")}>اعتماد وإصدار</button>
                          <button className="font-bold text-danger-700 underline" disabled={Boolean(busy)} onClick={() => runAction(run.id, "REJECT")}>رفض</button>
                        </div>
                      )}
                      {run.rejectionReason && <span className="text-xs text-danger-700">{run.rejectionReason}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
