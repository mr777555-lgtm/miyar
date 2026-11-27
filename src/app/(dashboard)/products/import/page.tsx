"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Pager } from "@/components/ui/Pager";
import { PageHeading } from "@/components/ui/Primitives";
import { IMPORT_PREVIEW_PAGE_SIZE } from "@/lib/import-limits";

type Row = {
  rowKey: string;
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
  branch: string;
  description: string;
  raw: string;
  issues: string[];
  existing: boolean;
};

type Branch = { id: string; name: string; code: string };

type Report = { ok: boolean; created: number; updated: number; stockUpdated: number; errors: string[] };

const UNITS = ["PIECE", "BOX", "KG", "LITER", "METER", "SERVICE", "OTHER"];

// مفتاح ثابت لكل صف مستورد؛ لا يجوز استخدام فهرس المصفوفة لأن حذف صف من الوسط
// يُزيح الفهارس فينقل React التركيز/الحقل إلى صف آخر أثناء التحرير.
let rowSequence = 0;
const nextRowKey = () => `row-${++rowSequence}`;

const emptyRow = (): Row => ({
  rowKey: nextRowKey(),
  sourceRow: 0,
  name: "", nameAr: "", sku: "", barcode: "",
  salePrice: 0, purchasePrice: null, vatRate: 0.15, unit: "PIECE",
  quantity: 0, reorderLevel: 0, category: "", branch: "", description: "",
  raw: "", issues: [], existing: false,
});

export default function ProductImportPage() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [previewPage, setPreviewPage] = useState(1);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState("");
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [dragging, setDragging] = useState(false);

  function patch(index: number, key: keyof Row, value: string) {
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, [key]: value } : row)));
    setReport(null);
  }

  async function parseFile(selected: File) {
    setFile(selected);
    setError(""); setReport(null); setWarnings([]); setRows([]); setPreviewPage(1);
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", selected);
      const res = await fetch("/api/products/import/parse", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "تعذّر قراءة الملف");
      setRows((data.rows ?? []).map((row: Row) => ({ ...row, rowKey: nextRowKey() })));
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

  const invalid = rows.filter((r) => !r.name.trim() || r.salePrice == null || r.salePrice < 0 || r.quantity < 0);
  const previewTotalPages = Math.max(1, Math.ceil(rows.length / IMPORT_PREVIEW_PAGE_SIZE));
  const currentPreviewPage = Math.min(previewPage, previewTotalPages);
  const visibleRows = rows.slice(
    (currentPreviewPage - 1) * IMPORT_PREVIEW_PAGE_SIZE,
    currentPreviewPage * IMPORT_PREVIEW_PAGE_SIZE,
  );

  async function commit() {
    if (!branchId) { setError("اختر الفرع أولاً"); return; }
    if (!rows.length) { setError("لا توجد صفوف للحفظ"); return; }
    if (invalid.length) { setError(`صحّح ${invalid.length} صف قبل الحفظ`); return; }
    setBusy(true); setError(""); setReport(null);
    try {
      const res = await fetch("/api/products/import/commit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          branchId,
          rows: rows.map(({ name, nameAr, sku, barcode, salePrice, purchasePrice, vatRate, unit, quantity, reorderLevel, category, description }) => ({
            name, nameAr, sku, barcode, salePrice, purchasePrice, vatRate, unit, quantity, reorderLevel, category, description,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "تعذّر الحفظ");
      setReport(data as Report);
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر الحفظ");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeading
        title="استيراد المنتجات والمخزون"
        subtitle="ارفع قائمة أسعار من مورد بصيغة Excel أو PDF، راجع الصفوف ثم احفظها في فرعك"
        action={<Link href="/products" className="btn-soft">← العودة للمنتجات</Link>}
      />

      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <div className="space-y-5">
          <section className="card">
            <p className="eyebrow mb-3">01 / رفع الملف</p>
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

            {error && <p className="mt-3 border-r-4 border-rose-500 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
            {warnings.length > 0 && (
              <ul className="mt-3 space-y-1 text-xs text-amber-700">
                {warnings.map((w, i) => <li key={i}>⚠ {w}</li>)}
              </ul>
            )}
          </section>

          {rows.length > 0 && (
            <section className="card">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="eyebrow">02 / معاينة وتصحيح</p>
                  <p className="micro mt-1">{rows.length} صف · يُعرض {visibleRows.length} في هذه الصفحة · المصدر: {source} · {invalid.length ? `${invalid.length} صف يحتاج تصحيح` : "كل الصفوف جاهزة"}</p>
                </div>
                <button type="button" className="btn-soft" onClick={() => { setRows((p) => [...p, emptyRow()]); setReport(null); }}>
                  + إضافة صف
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[1100px] text-xs">
                  <thead className="border-b bg-ink-900 text-paper-50">
                    <tr>
                      <th className="p-2">#</th>
                      <th className="p-2">الحالة</th>
                      <th className="p-2">الاسم</th>
                      <th className="p-2">الاسم العربي</th>
                      <th className="p-2">الرمز / الباركود</th>
                      <th className="p-2">سعر البيع</th>
                      <th className="p-2">سعر الشراء</th>
                      <th className="p-2">الكمية</th>
                      <th className="p-2">الوحدة</th>
                      <th className="p-2">الفئة</th>
                      <th className="p-2">ملاحظات</th>
                      <th className="p-2"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map((row, i) => {
                      const globalIndex = (currentPreviewPage - 1) * IMPORT_PREVIEW_PAGE_SIZE + i;
                      return (
                      <tr key={row.rowKey} className="border-b border-ink-900/10 last:border-0">
                        <td className="p-1 font-mono text-ink-400">{row.sourceRow || globalIndex + 1}</td>
                        <td className="p-1">
                          <span className={row.existing ? "bg-brass-100 px-1.5 py-0.5 font-bold text-brass-700" : "bg-ink-800 px-1.5 py-0.5 font-bold text-paper-50"}>
                            {row.existing ? "تحديث" : "جديد"}
                          </span>
                        </td>
                        <td className="p-1"><input className="input !px-2 !py-1 !text-xs" value={row.name} onChange={(e) => patch(globalIndex, "name", e.target.value)} /></td>
                        <td className="p-1"><input className="input !px-2 !py-1 !text-xs" value={row.nameAr} onChange={(e) => patch(globalIndex, "nameAr", e.target.value)} /></td>
                        <td className="p-1 space-y-1">
                          <input dir="ltr" className="input !px-2 !py-1 !text-xs" placeholder="SKU" value={row.sku} onChange={(e) => patch(globalIndex, "sku", e.target.value)} />
                          <input dir="ltr" className="input !px-2 !py-1 !text-xs" placeholder="Barcode" value={row.barcode} onChange={(e) => patch(globalIndex, "barcode", e.target.value)} />
                        </td>
                        <td className="p-1"><input dir="ltr" type="number" step="0.01" className="input !px-2 !py-1 !text-xs" value={row.salePrice ?? ""} onChange={(e) => patch(globalIndex, "salePrice", e.target.value)} /></td>
                        <td className="p-1"><input dir="ltr" type="number" step="0.01" className="input !px-2 !py-1 !text-xs" value={row.purchasePrice ?? ""} onChange={(e) => patch(globalIndex, "purchasePrice", e.target.value)} /></td>
                        <td className="p-1"><input dir="ltr" type="number" step="0.01" className="input !px-2 !py-1 !text-xs" value={row.quantity} onChange={(e) => patch(globalIndex, "quantity", e.target.value)} /></td>
                        <td className="p-1">
                          <select className="input !px-2 !py-1 !text-xs" value={row.unit} onChange={(e) => patch(globalIndex, "unit", e.target.value)}>
                            {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                          </select>
                        </td>
                        <td className="p-1"><input className="input !px-2 !py-1 !text-xs" value={row.category} onChange={(e) => patch(globalIndex, "category", e.target.value)} /></td>
                        <td className="p-1 text-rose-700">
                          {row.issues.length > 0 ? row.issues.join("، ") : <span className="text-ink-400">{row.raw ? "من الملف" : "—"}</span>}
                        </td>
                        <td className="p-1">
                          <button type="button" className="px-1 text-rose-600" title="إزالة الصف" onClick={() => setRows((p) => p.filter((_, j) => j !== globalIndex))}>✕</button>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pager
                page={currentPreviewPage}
                totalPages={previewTotalPages}
                onChange={setPreviewPage}
              />

              <div className="mt-5 flex flex-wrap items-end gap-4 border-t border-ink-900/10 pt-4">
                <label className="block">
                  <span className="label">الفرع المستهدف</span>
                  <select className="input mt-1 min-w-56" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                    {branches.length === 0 && <option value="">لا توجد فروع</option>}
                    {branches.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.code})</option>)}
                  </select>
                </label>
                <button className="btn-primary px-8" type="button" onClick={() => void commit()} disabled={busy || invalid.length > 0 || !branchId}>
                  {busy ? "جارٍ الحفظ..." : `حفظ ${rows.length} صنف`}
                </button>
              </div>
            </section>
          )}

          {report && (
            <section className="card border-r-4 border-brass-400">
              <p className="eyebrow mb-2">تم الاستيراد</p>
              <div className="flex flex-wrap gap-4 text-sm font-bold">
                <span>جديد: {report.created}</span>
                <span>محدّث: {report.updated}</span>
                <span>أرصدة محدّثة: {report.stockUpdated}</span>
              </div>
              {report.errors.length > 0 && (
                <ul className="mt-2 text-xs text-rose-700">{report.errors.map((e, i) => <li key={i}>• {e}</li>)}</ul>
              )}
              <Link href="/inventory" className="btn-soft mt-4 inline-block">عرض المخزون ←</Link>
            </section>
          )}
        </div>

        <aside className="space-y-5">
          <section className="card">
            <p className="eyebrow mb-3">القالب والإرشادات</p>
            <div className="space-y-2">
              <a className="btn-soft block text-center" href="/api/products/import/template">تنزيل قالب Excel</a>
              <a className="btn-soft block text-center" href="/api/products/import/template?format=csv">تنزيل قالب CSV</a>
            </div>
            <p className="micro mt-3 leading-relaxed">
              الأعمدة المعتمدة: sku، name، nameAr، barcode، salePrice، purchasePrice، vatRate، unit، quantity، category. تُقبل أيضاً مرادفات عربية مثل «رمز المنتج» و«سعر البيع» و«الكمية».
            </p>
          </section>

          <section className="card">
            <p className="eyebrow mb-3">سلوك الاستيراد</p>
            <ul className="space-y-2 text-xs leading-relaxed text-ink-600">
              <li>• يبحث النظام عن الصنف برمز SKU أو الباركود ويحدّثه إن وُجد، أو ينشئه جديداً.</li>
              <li>• الكمية تُعيَّن كرصيد حالي في الفرع المختار، ويُسجَّل حركة مخزون تدقيقية بالفرق.</li>
              <li>• الفئة تُنشأ تلقائياً إن لم تكن موجودة.</li>
              <li>• في PDF تُستخرج الأعمدة من النص؛ راجع المعاينة دائماً قبل الحفظ.</li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
