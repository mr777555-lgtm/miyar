"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { PageHeading } from "@/components/ui/Primitives";
import { PDF_IMPORT_APOLOGY, splitImportRows } from "@/lib/import-validation";

type Row = {
  sourceRow: number;
  name: string;
  nameAr: string;
  sku: string;
  barcode: string;
  salePrice: number | null;
  purchasePrice: number | null;
  vatRate: number;
  unit: string;
  quantity: number;
  reorderLevel: number;
  category: string;
  description: string;
};

type Branch = { id: string; name: string; code: string };

type Report = {
  ok: boolean;
  created: number;
  updated: number;
  stockUpdated: number;
  chunks?: number;
  skipped: number;
  errors: string[];
};

export default function ProductImportPage() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState("");
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [dragging, setDragging] = useState(false);

  async function parseFile(selected: File) {
    setFile(selected);
    setError(""); setReport(null); setWarnings([]); setRows([]);
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", selected);
      const res = await fetch("/api/products/import/parse", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "تعذّر قراءة الملف");
      setRows(data.rows ?? []);
      setWarnings(data.warnings ?? []);
      setBranches(data.branches ?? []);
      setBranchId(data.defaultBranchId ?? data.branches?.[0]?.id ?? "");
      setSource(data.source === "pdf" ? "PDF" : data.source === "csv" ? "CSV" : "Excel");
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر قراءة الملف");
    } finally {
      setBusy(false);
    }
  }

  const { valid, invalid } = splitImportRows(rows);
  const isPdf = source === "PDF" || Boolean(file?.name.toLowerCase().endsWith(".pdf"));

  async function commit() {
    if (!branchId) { setError("اختر الفرع أولاً"); return; }
    if (!valid.length) { setError("لا توجد صفوف صالحة للحفظ"); return; }
    setBusy(true); setError(""); setReport(null);
    try {
      const res = await fetch("/api/products/import/commit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          branchId,
          rows: valid.map(({ name, nameAr, sku, barcode, salePrice, purchasePrice, vatRate, unit, quantity, reorderLevel, category, description }) => ({
            name, nameAr, sku, barcode, salePrice, purchasePrice, vatRate, unit, quantity, reorderLevel, category, description,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "تعذّر الحفظ");
      setReport({ ...(data as Report), skipped: invalid.length });
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر الحفظ");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeading
        title="استيراد المنتجات والمخزون"
        subtitle="ارفع الملف، واحفظ الأصناف الصالحة مباشرة، وأصلح الباقي لاحقاً"
        action={<Link href="/products" className="btn-soft">← المنتجات</Link>}
      />

      <section className="card space-y-5">
        <div
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault(); setDragging(false);
            const dropped = e.dataTransfer.files?.[0];
            if (dropped) void parseFile(dropped);
          }}
          className={`border-2 border-dashed p-8 text-center transition ${dragging ? "border-brass-400 bg-brass-50" : "border-ink-200 bg-paper-50"}`}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,.xlsm,.csv,.pdf"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void parseFile(f); }}
          />
          <button type="button" className="btn-primary" onClick={() => inputRef.current?.click()} disabled={busy}>
            {busy ? "جارٍ التحليل..." : "اختر ملف Excel أو PDF"}
          </button>
          <p className="micro mt-3">أو اسحب الملف هنا · xlsx / csv / pdf · حتى 50 ميجابايت و50 ألف صف</p>
          {file && <p className="mt-2 text-xs font-bold text-ink-700" dir="auto">{file.name}</p>}
        </div>

        {isPdf && (
          <p className="border-r-4 border-warning-400 bg-warning-50 px-3 py-2 text-sm leading-relaxed text-warning-800">
            {PDF_IMPORT_APOLOGY}
          </p>
        )}

        {error && <p className="border-r-4 border-danger-500 bg-danger-50 px-3 py-2 text-sm text-danger-700">{error}</p>}
        {warnings.length > 0 && (
          <ul className="space-y-1 text-xs text-warning-700">
            {warnings.map((w, i) => <li key={i}>⚠ {w}</li>)}
          </ul>
        )}

        {rows.length > 0 && (
          <div className="border-t border-ink-900/10 pt-5">
            <div className="flex flex-wrap gap-3 text-sm font-bold">
              <span>الصفوف: {rows.length}</span>
              <span className="text-success-700">صالحة: {valid.length}</span>
              <span className="text-danger-700">متخطاة: {invalid.length}</span>
              <span className="text-ink-500">المصدر: {source}</span>
            </div>
            {invalid.length > 0 && (
              <p className="micro mt-2 text-danger-700">
                الصفوف الناقصة الاسم أو سعر البيع، أو ذات الكمية السالبة، لم تُحفظ. أصلحها في الملف وأعد استيرادها لاحقاً.
                {" "}أرقامها: {invalid.slice(0, 8).map((r) => r.sourceRow).join("، ")}{invalid.length > 8 ? "…" : ""}
              </p>
            )}

            <div className="mt-4 flex flex-wrap items-end gap-4">
              <label className="block">
                <span className="label">الفرع المستهدف</span>
                <select className="input mt-1 min-w-56" value={branchId} onChange={(e) => { setBranchId(e.target.value); setReport(null); }}>
                  {branches.length === 0 && <option value="">لا توجد فروع</option>}
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.code})</option>)}
                </select>
              </label>
              <button
                className="btn-primary px-8"
                type="button"
                onClick={() => void commit()}
                disabled={busy || valid.length === 0 || !branchId}
              >
                {busy ? "جارٍ الحفظ..." : `حفظ ${valid.length} صنف`}
              </button>
            </div>
          </div>
        )}

        {report && (
          <div className="border-r-4 border-brass-400 bg-paper-50 p-4">
            <p className="eyebrow mb-2">تم الاستيراد</p>
            <div className="flex flex-wrap gap-4 text-sm font-bold">
              <span>جديد: {report.created}</span>
              <span>محدّث: {report.updated}</span>
              <span>أرصدة محدّثة: {report.stockUpdated}</span>
              <span>متخطى: {report.skipped}</span>
              {report.chunks !== undefined && <span>دفعات: {report.chunks}</span>}
            </div>
            {report.errors.length > 0 && (
              <ul className="mt-2 text-xs text-danger-700">{report.errors.map((e, i) => <li key={i}>• {e}</li>)}</ul>
            )}
            <Link href="/inventory" className="btn-soft mt-4 inline-block">عرض المخزون ←</Link>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ink-900/10 pt-4">
          <div className="flex flex-wrap gap-2">
            <a className="btn-soft" href="/api/products/import/template">قالب Excel</a>
            <a className="btn-soft" href="/api/products/import/template?format=csv">قالب CSV</a>
          </div>
          <p className="micro">يُبحث عن الصنف بـSKU أو الباركود، وتُعيَّن الكمية كرصيد للفرع المختار.</p>
        </div>
      </section>
    </div>
  );
}
