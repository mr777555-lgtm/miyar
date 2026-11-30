import { formatCurrency, cn } from "@/lib/utils";
import type { StatusTone } from "@/lib/document-view";

/* ============================================================
   مِعْيار — ورقة المستند الموحّدة
   عرض سعر / أمر بيع / فاتورة بهوية «الدفتر الصناعي»:
   شريط حبر علوي، رقم تقني ضخم، ختم حالة، شبكة بيانات،
   جدول مواصفات، دفتر إجماليات، وتذييل موثّق.
   الواجهة (props) لم تتغيّر — نفس المحرك لكل المستندات.
   ============================================================ */

export interface DocumentLineView {
  name: string;
  code?: string | null;
  description?: string | null;
  quantity: number;
  unitPrice: number;
  discountAmount?: number;
  taxRate?: number;
  taxAmount?: number;
  lineTotal: number;
  invoicedQuantity?: number;
}

export interface DocumentMetaItem {
  label: string;
  value: string;
  ltr?: boolean;
}

export interface DocumentStep {
  label: string;
  value?: string;
  active?: boolean;
}

export interface DocumentSheetData {
  kindLabel: string;
  number: string;
  statusLabel: string;
  tone: StatusTone;
  issueDate: string;
  meta: DocumentMetaItem[];
  steps?: DocumentStep[];
  sellerName: string;
  sellerAddress: string;
  sellerVatNumber: string;
  sellerCrNumber?: string | null;
  buyerName?: string | null;
  buyerAddress?: string | null;
  buyerPhone?: string | null;
  buyerVatNumber?: string | null;
  buyerCrNumber?: string | null;
  lines: DocumentLineView[];
  subtotal: number;
  discount: number;
  vatRate: number;
  vatAmount: number;
  total: number;
  notes?: string | null;
  terms?: string | null;
  uuid?: string | null;
  qrDataUrl?: string;
  signatureLabels?: [string, string];
  badges?: string[];
  /** عملة عرض المبالغ أعلاه؛ الافتراضي SAR */
  documentCurrency?: string;
  /** معامل التحويل المُثبَّت إلى الريال؛ يُستخدم لإظهار المعادل */
  fxRateToSar?: number;
  /** ملاحظة عملة إضافية تظهر في دفتر الإجماليات (مثلاً: الإجمالي الأصلي بعملة أخرى) */
  currencyNote?: string;
}

function money(value: number, currency = "SAR") {
  return formatCurrency(value, currency);
}

const stampTone: Record<StatusTone, string> = {
  neutral: "border-ink-400 text-ink-600",
  info: "border-link-600 text-link-700",
  success: "border-success-600 text-success-700",
  warning: "border-brass-500 text-brass-700",
  danger: "border-danger-600 text-danger-700",
};

function StatusStamp({ label, tone }: { label: string; tone: StatusTone }) {
  return (
    <span className={cn("stamp inline-flex items-center gap-1.5 bg-paper-50/80", stampTone[tone])}>
      <span className="h-1.5 w-1.5 bg-current" />
      {label}
    </span>
  );
}

function MetaCell({ item }: { item: DocumentMetaItem }) {
  return (
    <div className="min-w-0 bg-paper-50 px-4 py-3">
      <p className="eyebrow truncate">{item.label}</p>
      <p
        className="mt-1 truncate font-mono text-[11px] font-semibold text-ink-800"
        dir={item.ltr ? "ltr" : undefined}
        title={item.value}
      >
        {item.value}
      </p>
    </div>
  );
}

function Flow({ steps }: { steps: DocumentStep[] }) {
  return (
    <div className="mt-6 flex flex-wrap items-stretch border-y border-ink-900/10 bg-paper-100/70">
      {steps.map((step, i) => (
        <div key={step.label} className="flex items-center">
          {i > 0 && <span className="px-1 text-brass-400">◆</span>}
          <div
            className={cn(
              "flex items-center gap-2 px-3 py-2.5",
              step.active ? "bg-ink-900 text-paper-50" : "text-ink-500",
            )}
          >
            <span
              className={cn(
                "grid h-5 w-5 place-items-center border font-mono text-[9px] font-bold",
                step.active ? "border-brass-400 text-brass-300" : "border-ink-300 text-ink-400",
              )}
            >
              {String(i + 1).padStart(2, "0")}
            </span>
            <span className="text-[11px] font-bold">{step.label}</span>
            {step.value && (
              <span className="font-mono text-[10px] opacity-70" dir="ltr">{step.value}</span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function BuyerBox({ data }: { data: DocumentSheetData }) {
  const hasBuyer = Boolean(data.buyerName || data.buyerVatNumber || data.buyerAddress || data.buyerPhone);
  if (!hasBuyer) return null;
  return (
    <div className="relative mt-6 border border-ink-900/15 bg-paper-50">
      <span className="absolute -top-[1px] right-4 bg-brass-400 px-2 py-0.5 font-display text-[9px] font-extrabold text-ink-950">
        {data.kindLabel === "عرض سعر" ? "مقدَّم إلى" : "إلى / المُستلم"}
      </span>
      <div className="flex flex-wrap items-start justify-between gap-4 px-4 pb-4 pt-5">
        <div className="min-w-0 space-y-1">
          <p className="font-display text-base font-extrabold text-ink-900">{data.buyerName ?? "—"}</p>
          {data.buyerAddress && <p className="text-xs text-ink-500">{data.buyerAddress}</p>}
          {data.buyerPhone && <p className="font-mono text-[11px] text-ink-500" dir="ltr">{data.buyerPhone}</p>}
        </div>
        <div className="text-left font-mono text-[10px] leading-relaxed text-ink-500" dir="ltr">
          {data.buyerVatNumber && <p>VAT · {data.buyerVatNumber}</p>}
          {data.buyerCrNumber && <p>CR · {data.buyerCrNumber}</p>}
        </div>
      </div>
    </div>
  );
}

function LineTable({ data }: { data: DocumentSheetData }) {
  const hasDiscount = data.lines.some((l) => Number(l.discountAmount ?? 0) > 0);
  return (
    <div className="mt-7">
      <p className="micro mb-2 flex items-center gap-2">
        <span className="h-px w-6 bg-brass-400" />
        جدول الأصناف والمواصفات / {String(data.lines.length).padStart(2, "0")} بنود
      </p>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="bg-ink-900 text-paper-50">
            <th className="w-10 border-b-2 border-brass-400 px-2 py-2.5 text-center font-mono text-[10px]">#</th>
            <th className="border-b-2 border-brass-400 px-2 py-2.5 text-right text-[11px] font-bold">الصنف / المواصفة</th>
            <th className="w-20 border-b-2 border-brass-400 px-2 py-2.5 text-center text-[11px] font-bold">الكمية</th>
            <th className="w-28 border-b-2 border-brass-400 px-2 py-2.5 text-center text-[11px] font-bold">سعر الوحدة</th>
            {hasDiscount && <th className="w-24 border-b-2 border-brass-400 px-2 py-2.5 text-center text-[11px] font-bold">الخصم</th>}
            <th className="w-24 border-b-2 border-brass-400 px-2 py-2.5 text-center text-[11px] font-bold">الضريبة</th>
            <th className="w-32 border-b-2 border-brass-400 px-2 py-2.5 text-left text-[11px] font-bold">المجموع</th>
          </tr>
        </thead>
        <tbody>
          {data.lines.map((line, i) => (
            <tr key={i} className="border-b border-ink-900/10 odd:bg-paper-100/50">
              <td className="px-2 py-3 text-center align-top">
                <span className="font-mono text-[10px] font-semibold text-brass-600">
                  {String(i + 1).padStart(2, "0")}
                </span>
              </td>
              <td className="px-2 py-3 text-right align-top">
                <p className="font-display text-[13px] font-bold text-ink-900">{line.name}</p>
                {line.description && <p className="mt-1 text-[11px] leading-relaxed text-ink-500">{line.description}</p>}
                {line.code && (
                  <p className="mt-1 font-mono text-[9px] tracking-wider text-ink-400" dir="ltr">[{line.code}]</p>
                )}
              </td>
              <td className="px-2 py-3 text-center align-top font-mono text-[11px] font-semibold tabular-nums text-ink-800" dir="ltr">
                {Number(line.quantity).toLocaleString("en-US")}
                {line.invoicedQuantity !== undefined && (
                  <span className="mt-1 block font-sans text-[9px] font-normal text-brass-600">
                    فوّر {Number(line.invoicedQuantity).toLocaleString("en-US")}
                  </span>
                )}
              </td>
              <td className="px-2 py-3 text-center align-top font-mono text-[11px] tabular-nums text-ink-600" dir="ltr">{money(line.unitPrice, data.documentCurrency)}</td>
              {hasDiscount && (
                <td className="px-2 py-3 text-center align-top font-mono text-[11px] tabular-nums text-ink-500" dir="ltr">
                  {Number(line.discountAmount ?? 0) > 0 ? money(Number(line.discountAmount), data.documentCurrency) : "—"}
                </td>
              )}
              <td className="px-2 py-3 text-center align-top font-mono text-[11px] tabular-nums text-ink-500" dir="ltr">{money(Number(line.taxAmount ?? 0), data.documentCurrency)}</td>
              <td className="px-2 py-3 text-left align-top font-mono text-[11px] font-bold tabular-nums text-ink-900" dir="ltr">{money(line.lineTotal, data.documentCurrency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LedgerRow({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className={cn("flex items-center justify-between gap-4 border-b border-ink-900/10 px-4 py-2 text-[12px] last:border-0", muted ? "text-ink-400" : "text-ink-600")}>
      <span>{label}</span>
      <span className="font-mono font-semibold tabular-nums text-ink-800" dir="ltr">{value}</span>
    </div>
  );
}

function Totals({ data }: { data: DocumentSheetData }) {
  const currency = data.documentCurrency ?? "SAR";
  const sarEquivalent = currency !== "SAR" && data.fxRateToSar
    ? Math.round((data.total * data.fxRateToSar + Number.EPSILON) * 100) / 100
    : null;
  return (
    <div className="mt-6 flex justify-end">
      <div className="w-full max-w-[330px]">
        <div className="border border-ink-900/15 bg-paper-50">
          <LedgerRow label="المجموع قبل الضريبة" value={money(data.subtotal, currency)} />
          {data.discount > 0 && <LedgerRow label="الخصم" value={`− ${money(data.discount, currency)}`} muted />}
          <LedgerRow label={`ضريبة القيمة المضافة (${Math.round(data.vatRate * 100)}%)`} value={money(data.vatAmount, currency)} />
        </div>
        <div className="relative mt-2 overflow-hidden border-2 border-ink-900 bg-ink-950 px-4 py-3 text-paper-50">
          <span className="absolute inset-y-0 right-0 w-1 bg-brass-400" />
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold">الإجمالي شامل الضريبة ({currency})</p>
              <p className="micro mt-0.5 !text-brass-300">TOTAL PAYABLE</p>
            </div>
            <p className="font-mono text-2xl font-bold tabular-nums" dir="ltr">{money(data.total, currency)}</p>
          </div>
        </div>
        {sarEquivalent !== null && (
          <div className="mt-2 flex justify-between border border-ink-900/15 bg-paper-50 px-3 py-2 text-[11px] text-ink-600">
            <span>المعادل بالريال (سعر مُثبَّت)</span>
            <span className="font-mono font-bold tabular-nums" dir="ltr">{money(sarEquivalent, "SAR")}</span>
          </div>
        )}
        {data.currencyNote && (
          <p className="mt-2 text-[10px] leading-relaxed text-ink-500">{data.currencyNote}</p>
        )}
      </div>
    </div>
  );
}

function CornerTicks() {
  return (
    <>
      <span className="pointer-events-none absolute right-0 top-0 h-3 w-3 border-r-2 border-t-2 border-brass-400" />
      <span className="pointer-events-none absolute left-0 top-0 h-3 w-3 border-l-2 border-t-2 border-brass-400" />
      <span className="pointer-events-none absolute bottom-0 right-0 h-3 w-3 border-b-2 border-r-2 border-brass-400" />
      <span className="pointer-events-none absolute bottom-0 left-0 h-3 w-3 border-b-2 border-l-2 border-brass-400" />
    </>
  );
}

function Footer({ data }: { data: DocumentSheetData }) {
  const [leftSig, rightSig] = data.signatureLabels ?? [];
  return (
    <div className="mt-9 border-t-2 border-double border-ink-900/20 pt-5">
      {data.badges && data.badges.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {data.badges.map((b) => (
            <span key={b} className="border border-brass-300 bg-brass-50 px-2 py-1 text-[9px] font-bold text-brass-700">{b}</span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div className="min-w-0 flex-1 space-y-2">
          {(data.notes || data.terms) && (
            <div className="max-w-lg border-r-2 border-brass-300 pr-3">
              {data.notes && <p className="whitespace-pre-line text-[11px] leading-relaxed text-ink-600">{data.notes}</p>}
              {data.terms && <p className="mt-1 whitespace-pre-line text-[10px] leading-relaxed text-ink-400">الشروط: {data.terms}</p>}
            </div>
          )}
          <p className="text-[10px] font-bold text-ink-500">
            مِعْيار · وثيقة مُعدّة وفق متطلبات الفوترة الإلكترونية ZATCA
          </p>
          {data.uuid && <p className="font-mono text-[9px] text-ink-400" dir="ltr">UUID · {data.uuid}</p>}
        </div>

        {data.qrDataUrl ? (
          <div className="relative shrink-0 border border-ink-900/20 bg-white p-3">
            <CornerTicks />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={data.qrDataUrl} alt="QR Code" className="h-24 w-24" />
            <p className="mt-1.5 text-center text-[9px] font-bold text-ink-600">امسح للتحقق من المستند</p>
          </div>
        ) : leftSig ? (
          <div className="grid shrink-0 grid-cols-2 gap-8 pt-2 text-center">
            {[leftSig, rightSig].map((label) => (
              <div key={label}>
                <div className="mb-2 flex h-10 items-end justify-center border-b border-ink-400/60">
                  <span className="pb-1 font-display text-sm text-ink-300">×</span>
                </div>
                <p className="text-[10px] font-bold text-ink-500">{label}</p>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function A4Sheet({ data }: { data: DocumentSheetData }) {
  const tail = data.number.split("-").pop() ?? data.number;
  return (
    <div className="document-sheet relative mx-auto max-w-4xl overflow-hidden border border-ink-900/15 bg-paper-50 text-ink-900 shadow-sheet" dir="rtl">
      {/* شريط الحبر العلوي */}
      <div className="bg-ink-950 px-6 py-3 text-paper-50 sm:px-10">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="grid h-8 w-8 place-items-center border border-brass-400 font-display text-sm font-extrabold text-brass-300">م</span>
            <div>
              <p className="font-display text-sm font-extrabold tracking-wide">مِعْيار</p>
              <p className="micro !text-ink-400">ZATCA · جاهزية للاختبار — غير معتمد رسمياً</p>
            </div>
          </div>
          <div className="text-left">
            <p className="micro !text-brass-300">SPEC / {data.kindLabel}</p>
            <p className="mt-0.5 font-mono text-[9px] tracking-widest text-ink-400" dir="ltr">SAUDI ARABIA · RTL</p>
          </div>
        </div>
      </div>
      <div className="h-[3px] bg-brass-400" />

      <div className="relative px-6 pb-8 pt-7 sm:px-10">
        <header className="flex flex-wrap items-start justify-between gap-6">
          <div className="min-w-0 flex-1">
            <p className="eyebrow">{data.kindLabel} / وثيقة رسمية</p>
            <h1 className="mt-1 font-display text-2xl font-extrabold tracking-tight text-ink-900">{data.sellerName}</h1>
            <p className="mt-1 text-xs text-ink-500">{data.sellerAddress}</p>
            <p className="mt-1 font-mono text-[10px] tracking-wide text-ink-400" dir="ltr">
              VAT · {data.sellerVatNumber} &nbsp; / &nbsp; CR · {data.sellerCrNumber ?? "—"}
            </p>
          </div>
          <div className="relative shrink-0 text-left">
            <span className="pointer-events-none absolute -top-5 left-0 select-none font-mono text-[46px] font-bold leading-none text-ink-900/[0.05]" aria-hidden>
              {tail}
            </span>
            <p className="micro">رقم المستند</p>
            <p className="relative mt-0.5 font-mono text-xl font-bold tracking-tight text-ink-900" dir="ltr">{data.number}</p>
            <div className="relative mt-3 flex justify-end"><StatusStamp label={data.statusLabel} tone={data.tone} /></div>
          </div>
        </header>

        {data.steps && data.steps.length > 0 && <Flow steps={data.steps} />}

        <div className="mt-5 grid grid-cols-2 gap-px border border-ink-900/10 bg-ink-900/10 sm:grid-cols-4">
          <MetaCell item={{ label: "التاريخ", value: data.issueDate }} />
          {data.meta.map((item) => <MetaCell key={item.label} item={item} />)}
        </div>

        <BuyerBox data={data} />
        <LineTable data={data} />
        <Totals data={data} />
        <Footer data={data} />
      </div>
    </div>
  );
}

function ThermalSheet({ data }: { data: DocumentSheetData }) {
  return (
    <div className="receipt-thermal mx-auto bg-white p-3 text-[10px] leading-[1.5] text-black" style={{ width: "80mm" }} dir="rtl">
      <div className="border-y-[3px] border-black py-1.5 text-center">
        <p className="font-display text-sm font-extrabold">{data.sellerName}</p>
        <p>{data.sellerAddress}</p>
        <p dir="ltr" className="mt-0.5 font-mono text-[9px]">VAT: {data.sellerVatNumber}</p>
        {data.sellerCrNumber && <p dir="ltr" className="font-mono text-[9px]">CR: {data.sellerCrNumber}</p>}
      </div>
      <div className="mt-2 flex justify-between font-bold">
        <span>{data.kindLabel}</span>
        <span dir="ltr" className="font-mono">{data.number}</span>
      </div>
      <div className="mt-1 flex justify-between">
        <span>{data.statusLabel}</span>
        <span dir="ltr" className="font-mono">{data.issueDate}</span>
      </div>
      {data.steps && (
        <p className="mt-1 text-center text-[8px]">
          {data.steps.map((s) => s.label).join(" ← ")}
        </p>
      )}
      <div className="my-2 border-t border-dashed border-black" />
      {data.buyerName && (
        <>
          <p className="font-bold">العميل: {data.buyerName}</p>
          {data.buyerVatNumber && <p dir="ltr" className="font-mono text-[9px]">VAT: {data.buyerVatNumber}</p>}
          {data.buyerPhone && <p dir="ltr" className="font-mono text-[9px]">{data.buyerPhone}</p>}
          <div className="my-2 border-t border-dashed border-black" />
        </>
      )}
      <table className="w-full text-[9px]">
        <thead>
          <tr className="border-b border-black text-right">
            <th className="py-1">الصنف</th>
            <th className="py-1 text-center">ك</th>
            <th className="py-1 text-center">السعر</th>
            <th className="py-1 text-left">المجموع</th>
          </tr>
        </thead>
        <tbody>
          {data.lines.map((line, i) => (
            <tr key={i} className="border-b border-dotted border-neutral-400">
              <td className="py-1">
                {line.name}
                {line.code && <span className="block font-mono text-[8px]" dir="ltr">{line.code}</span>}
              </td>
              <td className="py-1 text-center font-mono" dir="ltr">{Number(line.quantity).toLocaleString("en-US")}</td>
              <td className="py-1 text-center font-mono" dir="ltr">{money(line.unitPrice, data.documentCurrency)}</td>
              <td className="py-1 text-left font-mono" dir="ltr">{money(line.lineTotal, data.documentCurrency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="my-2 border-t border-dashed border-black" />
      <div className="space-y-0.5">
        <div className="flex justify-between"><span>قبل الضريبة</span><span dir="ltr" className="font-mono">{money(data.subtotal, data.documentCurrency)}</span></div>
        {data.discount > 0 && <div className="flex justify-between"><span>الخصم</span><span dir="ltr" className="font-mono">− {money(data.discount, data.documentCurrency)}</span></div>}
        <div className="flex justify-between"><span>ضريبة ({Math.round(data.vatRate * 100)}%)</span><span dir="ltr" className="font-mono">{money(data.vatAmount, data.documentCurrency)}</span></div>
        <div className="mt-1 flex justify-between border-y-[3px] border-black py-1 text-xs font-black">
          <span>الإجمالي ({data.documentCurrency ?? "SAR"})</span><span dir="ltr" className="font-mono">{money(data.total, data.documentCurrency)}</span>
        </div>
        {data.documentCurrency && data.documentCurrency !== "SAR" && data.fxRateToSar && (
          <div className="flex justify-between text-[8px]">
            <span>المعادل بالريال</span>
            <span dir="ltr" className="font-mono">{money(Math.round((data.total * data.fxRateToSar + Number.EPSILON) * 100) / 100, "SAR")}</span>
          </div>
        )}
        {data.currencyNote && <p className="mt-1 text-[8px]">{data.currencyNote}</p>}
      </div>
      {data.notes && <p className="mt-2 whitespace-pre-line text-[9px]">{data.notes}</p>}
      <div className="my-2 border-t border-dashed border-black" />
      <div className="flex flex-col items-center gap-1">
        {data.qrDataUrl && <img src={data.qrDataUrl} alt="QR Code" className="h-24 w-24" />}
        <p className="text-center text-[8px] font-bold">{data.qrDataUrl ? "فاتورة إلكترونية — جاهزية للاختبار" : data.kindLabel}</p>
        {data.signatureLabels && (
          <div className="mt-2 grid w-full grid-cols-2 gap-4 text-center text-[8px]">
            <span>{data.signatureLabels[0]}</span><span>{data.signatureLabels[1]}</span>
          </div>
        )}
      </div>
    </div>
  );
}

export function DocumentSheet({ data, variant = "a4" }: { data: DocumentSheetData; variant?: "a4" | "thermal" }) {
  return variant === "thermal" ? <ThermalSheet data={data} /> : <A4Sheet data={data} />;
}
