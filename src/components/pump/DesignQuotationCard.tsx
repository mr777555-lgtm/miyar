"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

type QuoteItem = {
  itemName: string;
  description: string;
  quantity: number;
  unitPrice: number;
};

type PumpRun = {
  section: string;
  quoteNo: string;
  client: string;
  priced: boolean;
  netTotal: number;
  quoteItems: QuoteItem[];
  at: string;
};

type Customer = { id: string; name: string; nameAr?: string | null };

type QuotationLine = {
  productId: null;
  itemName: string;
  itemCode: string;
  description: string;
  quantity: number;
  unitPrice: number;
  taxRate: number;
};

const STORAGE_KEY = "miyar.design-quotation.runs";

function localDay(offset: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** يحوّل آخر نتيجة هندسية مُسعَّرة إلى عرض سعر عبر إنشاء مستند عادي، بلا تجاوز صلاحيات API. */
export function DesignQuotationCard({ section }: { section?: string }) {
  const [runs, setRuns] = useState<PumpRun[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerId, setCustomerId] = useState("");
  const [converted, setConverted] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<{ text: string; href: string } | null>(null);

  useEffect(() => {
    let alive = true;
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
      if (Array.isArray(saved)) setConverted(saved.filter((value): value is string => typeof value === "string"));
    } catch {
      /* التخزين المحلي اختياري ولا يمنع العمل */
    }
    Promise.allSettled([
      fetch("/api/pump/runs", { cache: "no-store" }),
      fetch("/api/customers", { cache: "no-store" }),
    ]).then(async ([runsResult, customersResult]) => {
      if (!alive) return;
      if (runsResult.status === "fulfilled" && runsResult.value.ok) {
        const data = (await runsResult.value.json()) as { runs?: PumpRun[]; canManageQuotations?: boolean };
        setRuns(Array.isArray(data.runs) ? data.runs : []);
        setCanManage(data.canManageQuotations === true);
      }
      if (customersResult.status === "fulfilled" && customersResult.value.ok) {
        const data = (await customersResult.value.json()) as { customers?: Customer[] };
        setCustomers(Array.isArray(data.customers) ? data.customers : []);
      }
    });
    return () => { alive = false; };
  }, []);

  const run = useMemo(() => {
    const wanted = String(section ?? "").toLowerCase();
    const priced = (row: PumpRun) => row.priced && (row.quoteItems.length > 0 || row.netTotal > 0);
    return runs.find((row) => row.section.toLowerCase() === wanted && priced(row))
      ?? runs.find(priced)
      ?? runs.find((row) => row.priced);
  }, [runs, section]);

  const alreadyConverted = Boolean(run && converted.includes(run.quoteNo));
  const totalItems = run?.quoteItems.length ?? 0;
  const ready = Boolean(
    run && canManage && customerId && !alreadyConverted && !saving
    && run.priced && (totalItems > 0 || run.netTotal > 0),
  );

  function linesForRun(selected: PumpRun): QuotationLine[] {
    const fromEngine = selected.quoteItems.slice(0, 20).map((item) => ({
      productId: null,
      itemName: item.itemName.slice(0, 120),
      itemCode: selected.quoteNo.slice(0, 120),
      description: (item.description || `من نتيجة التصميم ${selected.quoteNo}`).slice(0, 300),
      quantity: Number.isFinite(item.quantity) && item.quantity > 0 ? item.quantity : 1,
      unitPrice: Number(item.unitPrice.toFixed(2)),
      taxRate: 0.15,
    }));
    if (fromEngine.length) return fromEngine;
    return [{
      productId: null,
      itemName: `تصميم هندسي — ${selected.section}`.slice(0, 120),
      itemCode: selected.quoteNo.slice(0, 120),
      description: `نتيجة ${selected.quoteNo} — راجع الافتراضات الهندسية قبل الاعتماد.`.slice(0, 300),
      quantity: 1,
      unitPrice: Number(selected.netTotal.toFixed(2)),
      taxRate: 0.15,
    }];
  }

  async function createQuotation() {
    if (!run || !ready) return;
    setSaving(true);
    setError("");
    setNotice(null);
    try {
      const response = await fetch("/api/quotations", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          // منع التحويل المزدوج على الخادم، لا في هذا المتصفح فقط.
          "idempotency-key": `design-${run.quoteNo.slice(0, 100)}`,
        },
        body: JSON.stringify({
          customerId,
          issueDate: localDay(0),
          validUntil: localDay(30),
          reference: run.quoteNo.slice(0, 120),
          notes: `مبني على نتيجة مكتب التصميم ${run.quoteNo}. الأسعار تقديرية وتحتاج مراجعة الافتراضات قبل الاعتماد.`.slice(0, 500),
          terms: "راجع التقرير الفني والافتراضات الهندسية قبل توقيع العرض.",
          vatRate: 0.15,
          lines: linesForRun(run),
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        quotationId?: string;
        number?: string;
      };
      if (!response.ok || !data.quotationId) {
        setError(data.error ?? "تعذّر إنشاء عرض السعر من نتيجة التصميم");
        return;
      }
      const next = [...new Set([...converted, run.quoteNo])];
      setConverted(next);
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next.slice(-100))); } catch { /* اختياري */ }
      setNotice({
        text: `تم إنشاء عرض السعر ${data.number ?? ""} من النتيجة ${run.quoteNo}`,
        href: `/quotations/${data.quotationId}/print`,
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="eyebrow mb-1">من التصميم إلى البيع</p>
          <h2 className="text-sm font-bold text-ink-900">تحويل نتيجة التصميم إلى عرض سعر</h2>
        </div>
        {run && (
          <span className="border border-ink-900/10 bg-paper-100 px-2 py-1 text-[11px] font-semibold text-ink-600">
            {run.priced ? `مُسعَّر — ${totalItems} بند` : "تقرير فني بلا تسعير"}
          </span>
        )}
      </div>

      {!run ? (
        <p className="mt-3 text-xs leading-relaxed text-ink-500">
          أنشئ تقريراً في الأداة أعلاه أولاً؛ تظهر نتيجته هنا لتحويلها إلى عرض سعر.
        </p>
      ) : (
        <>
          <p className="mt-3 text-xs leading-relaxed text-ink-500">
            آخر نتيجة: <span dir="ltr" className="font-mono text-ink-700">{run.quoteNo}</span>
            {run.client && run.client !== "—" ? ` — ${run.client}` : ""}
            {" — "}
            <span dir="ltr" className="font-mono">{new Date(run.at).toLocaleString("ar-SA-u-nu-latn")}</span>
          </p>

          {!canManage && (
            <p className="mt-2 border border-brass-400/40 bg-brass-100/40 p-2 text-xs text-ink-700">
              صلاحية «إنشاء وتعديل عروض الأسعار» غير مفعّلة لهذا الدور؛ راجع المتحكم في مصفوفة الصلاحيات.
            </p>
          )}
          {canManage && run.priced && totalItems === 0 && run.netTotal <= 0 && (
            <p className="mt-2 text-xs text-ink-500">لا توجد بنود مالية في هذه النتيجة؛ اختر تقريراً مُسعَّراً.</p>
          )}
          {alreadyConverted && (
            <p className="mt-2 text-xs text-ink-600">تم تحويل هذه النتيجة إلى عرض سعر على هذا الجهاز؛ يمكن إنشاؤها مرة أخرى من صفحة عروض الأسعار.</p>
          )}

          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-xs font-semibold text-ink-600">
              العميل
              <select
                value={customerId}
                onChange={(event) => setCustomerId(event.target.value)}
                disabled={!canManage || alreadyConverted}
                className="w-full border border-ink-900/15 bg-paper-50 px-3 py-2 text-sm font-normal text-ink-900"
              >
                <option value="">— اختر عميلاً —</option>
                {customers.map((item) => (
                  <option key={item.id} value={item.id}>{item.nameAr || item.name}</option>
                ))}
              </select>
            </label>
            <button type="button" className="btn-primary" onClick={createQuotation} disabled={!ready}>
              {saving ? "جارٍ الإنشاء…" : "إنشاء عرض السعر"}
            </button>
          </div>

          {canManage && customers.length === 0 && (
            <p className="mt-2 text-xs text-ink-500">لا يوجد عملاء متاحون؛ أضف عميلاً من صفحة العملاء أولاً.</p>
          )}
          {error && <p role="alert" className="mt-2 text-xs font-semibold text-ink-900">{error}</p>}
          {notice && (
            <p className="mt-2 text-xs text-ink-700">
              {notice.text} — <Link href={notice.href} className="font-semibold text-brass-600 underline">فتح العرض ↗</Link>
            </p>
          )}
        </>
      )}
    </section>
  );
}
