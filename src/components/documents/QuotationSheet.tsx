import React from "react";
import { cn, formatCurrency } from "@/lib/utils";
import type { DocumentSheetData } from "./DocumentSheet";

/* ============================================================
   مِعْيار — قالب عرض السعر المُعاد تصميمه
   ترويسة بهوية الشركة، بطاقات بائع/مشتري، جدول بنود موسّع،
   دفتر إجماليات مع المعادل بالريال، شروط وبنود، وتذييل توثيق.
   قالب مستقل عن المستندات الأخرى حتى لا تتأثر الفواتير/A4 الحراري.
   ============================================================ */

export interface QuotationSheetData extends DocumentSheetData {
  brand: { appName: string; tagline: string; logoText: string; logoUrl: string };
  sellerPhone?: string | null;
  sellerEmail?: string | null;
  sellerCity?: string | null;
  sellerRegion?: string | null;
  buyerEmail?: string | null;
  buyerCity?: string | null;
  fxSource?: string | null;
  fxEffectiveDate?: string | null;
}

function money(value: number, currency = "SAR") {
  return formatCurrency(value, currency);
}

function sarEquivalent(total: number, currency: string, rate?: number) {
  if (currency === "SAR" || !rate) return null;
  return Math.round((total * rate + Number.EPSILON) * 100) / 100;
}

function Identity({ data }: { data: QuotationSheetData }) {
  return (
    <header className="bg-ink-950 px-6 py-6 text-paper-50 sm:px-9">
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div className="flex min-w-0 items-center gap-3">
          {data.brand.logoUrl ? (
            // المسار محلي مُتحقَّق منه في lib/theme.ts — لا موارد خارجية.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={data.brand.logoUrl} alt="" className="h-12 w-12 shrink-0 border border-brass-400 object-contain" />
          ) : (
            <span className="grid h-12 w-12 shrink-0 place-items-center border-2 border-brass-400 font-display text-2xl font-extrabold text-brass-300">
              {data.brand.logoText}
            </span>
          )}
          <div className="min-w-0">
            <p className="font-display text-lg font-extrabold leading-tight">{data.brand.appName}</p>
            <p className="micro mt-1 !text-brass-300">{data.brand.tagline}</p>
          </div>
        </div>
        <div className="text-left">
          <p className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl">عرض سعر</p>
          <p className="mt-1 font-mono text-[11px] tracking-wider text-paper-200/80" dir="ltr">{data.number}</p>
          <span className="stamp mt-2 inline-flex border-brass-400 bg-paper-50/90 !text-brass-800">
            {data.statusLabel}
          </span>
        </div>
      </div>
      <div className="mt-5 flex flex-wrap gap-2 border-t border-paper-50/15 pt-3">
        <span className="bg-brass-400 px-2 py-1 text-[10px] font-extrabold text-ink-950">QUOTATION</span>
        {data.badges?.map((badge) => (
          <span key={badge} className="border border-paper-50/25 px-2 py-1 text-[10px] text-paper-100">{badge}</span>
        ))}
      </div>
    </header>
  );
}

function MetaGrid({ data }: { data: QuotationSheetData }) {
  return (
    <section className="grid grid-cols-2 gap-px border-b border-ink-900/10 bg-ink-900/10 sm:grid-cols-4">
      <div className="bg-paper-50 px-5 py-3">
        <p className="eyebrow">رقم العرض</p>
        <p className="mt-1 font-mono text-[11px] font-bold text-ink-900" dir="ltr">{data.number}</p>
      </div>
      {data.meta.map((item) => (
        <div key={item.label} className="bg-paper-50 px-5 py-3">
          <p className="eyebrow">{item.label}</p>
          <p className="mt-1 truncate font-mono text-[11px] font-bold text-ink-900" dir={item.ltr ? "ltr" : undefined} title={item.value}>
            {item.value}
          </p>
        </div>
      ))}
    </section>
  );
}

function PartyCard({ title, name, address, extras, vat, cr }: {
  title: string;
  name: string;
  address?: string | null;
  extras?: Array<string | null | undefined>;
  vat?: string | null;
  cr?: string | null;
}) {
  return (
    <div className="relative border border-ink-900/15 bg-paper-50 px-4 pb-4 pt-5">
      <span className="absolute -top-[1px] right-4 bg-ink-900 px-2 py-0.5 font-display text-[9px] font-extrabold text-paper-50">
        {title}
      </span>
      <p className="font-display text-sm font-extrabold text-ink-900">{name}</p>
      {address && <p className="mt-1 text-[11px] leading-relaxed text-ink-600">{address}</p>}
      {extras?.filter(Boolean).length ? (
        <p className="mt-1 text-[10px] text-ink-500">{extras.filter(Boolean).join(" · ")}</p>
      ) : null}
      <div className="mt-2 space-y-0.5 font-mono text-[10px] text-ink-500" dir="ltr">
        {vat && <p>VAT · {vat}</p>}
        {cr && <p>CR · {cr}</p>}
      </div>
    </div>
  );
}

function LineTable({ data }: { data: QuotationSheetData }) {
  const currency = data.documentCurrency ?? "SAR";
  return (
    <section className="px-6 sm:px-9">
      <div className="mb-2 flex items-center justify-between border-b border-ink-900/15 pb-1.5">
        <h2 className="font-display text-xs font-extrabold text-ink-800">مواصفات البنود</h2>
        <span className="micro">ITEM SCHEDULE · {data.lines.length}</span>
      </div>
      <table className="w-full border-collapse text-[11px]">
        <thead>
          <tr className="bg-ink-900 text-paper-50">
            <th className="px-2 py-2 text-right font-bold">#</th>
            <th className="px-2 py-2 text-right font-bold">الصنف / الوصف</th>
            <th className="px-2 py-2 text-center font-bold">الكمية</th>
            <th className="px-2 py-2 text-center font-bold">السعر</th>
            <th className="px-2 py-2 text-center font-bold">الخصم</th>
            <th className="px-2 py-2 text-center font-bold">الضريبة</th>
            <th className="px-2 py-2 text-left font-bold">الإجمالي</th>
          </tr>
        </thead>
        <tbody>
          {data.lines.map((line, i) => (
            <tr key={`${line.code ?? line.name}-${i}`} className="border-b border-ink-900/10 align-top">
              <td className="px-2 py-2 font-mono text-ink-400">{String(i + 1).padStart(2, "0")}</td>
              <td className="px-2 py-2">
                <p className="font-bold text-ink-900">{line.name}</p>
                {line.code && <p className="mt-0.5 font-mono text-[9px] text-ink-500" dir="ltr">{line.code}</p>}
                {line.description && <p className="mt-0.5 text-[10px] text-ink-500">{line.description}</p>}
              </td>
              <td className="px-2 py-2 text-center font-mono tabular-nums" dir="ltr">{Number(line.quantity).toLocaleString("en-US")}</td>
              <td className="px-2 py-2 text-center font-mono tabular-nums" dir="ltr">{money(line.unitPrice, currency)}</td>
              <td className="px-2 py-2 text-center font-mono tabular-nums text-ink-500" dir="ltr">
                {Number(line.discountAmount ?? 0) > 0 ? money(Number(line.discountAmount), currency) : "—"}
              </td>
              <td className="px-2 py-2 text-center font-mono tabular-nums text-ink-500" dir="ltr">
                {Number(line.taxAmount ?? 0) > 0 ? money(Number(line.taxAmount), currency) : "—"}
              </td>
              <td className="px-2 py-2 text-left font-mono font-bold tabular-nums text-ink-900" dir="ltr">{money(line.lineTotal, currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Totals({ data }: { data: QuotationSheetData }) {
  const currency = data.documentCurrency ?? "SAR";
  const equivalent = sarEquivalent(data.total, currency, data.fxRateToSar);
  return (
    <div className="w-full max-w-[330px]">
      <div className="border border-ink-900/15 bg-paper-50">
        <div className="flex justify-between border-b border-ink-900/10 px-3 py-2 text-[11px]">
          <span className="text-ink-600">المجموع قبل الضريبة</span>
          <span className="font-mono font-bold tabular-nums text-ink-900" dir="ltr">{money(data.subtotal, currency)}</span>
        </div>
        {data.discount > 0 && (
          <div className="flex justify-between border-b border-ink-900/10 px-3 py-2 text-[11px]">
            <span className="text-ink-600">الخصم</span>
            <span className="font-mono font-bold tabular-nums text-ink-600" dir="ltr">− {money(data.discount, currency)}</span>
          </div>
        )}
        <div className="flex justify-between px-3 py-2 text-[11px]">
          <span className="text-ink-600">ضريبة القيمة المضافة ({Math.round(data.vatRate * 100)}%)</span>
          <span className="font-mono font-bold tabular-nums text-ink-900" dir="ltr">{money(data.vatAmount, currency)}</span>
        </div>
      </div>
      <div className="mt-2 border-2 border-ink-900 bg-ink-950 px-3 py-3 text-paper-50">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold">الإجمالي شامل الضريبة ({currency})</p>
            <p className="micro mt-0.5 !text-brass-300">TOTAL PAYABLE</p>
          </div>
          <p className="font-mono text-xl font-bold tabular-nums" dir="ltr">{money(data.total, currency)}</p>
        </div>
      </div>
      {equivalent !== null && (
        <div className="mt-2 flex justify-between border border-ink-900/15 bg-paper-50 px-3 py-2 text-[10px] text-ink-600">
          <span>المعادل بالريال (سعر مُثبَّت)</span>
          <span className="font-mono font-bold tabular-nums text-ink-900" dir="ltr">{money(equivalent, "SAR")}</span>
        </div>
      )}
      {currency !== "SAR" && (data.fxSource || data.fxEffectiveDate) && (
        <p className="mt-1 text-[9px] leading-relaxed text-ink-500">
          مصدر السعر: {data.fxSource ?? "—"} · تاريخ النفاذ: {data.fxEffectiveDate ?? "—"} — السعر مُثبَّت من الإدارة.
        </p>
      )}
    </div>
  );
}

function NotesAndTerms({ data }: { data: QuotationSheetData }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <h3 className="rule-label">ملاحظات العرض</h3>
        <p className="min-h-[52px] whitespace-pre-line border border-ink-900/10 bg-paper-50 px-3 py-2 text-[10px] leading-relaxed text-ink-600">
          {data.notes || "—"}
        </p>
      </div>
      <div>
        <h3 className="rule-label">الشروط والبنود</h3>
        <p className="min-h-[52px] whitespace-pre-line border border-ink-900/10 bg-paper-50 px-3 py-2 text-[10px] leading-relaxed text-ink-600">
          {data.terms || "—"}
        </p>
      </div>
    </div>
  );
}

function Signatures({ data }: { data: QuotationSheetData }) {
  const [left, right] = data.signatureLabels ?? ["اعتماد المورد", "قبول العميل"];
  return (
    <section className="grid grid-cols-2 gap-6 px-6 pb-6 pt-2 sm:px-9">
      {[left, right].map((label) => (
        <div key={label} className="border-t border-ink-900/40 pt-2">
          <p className="text-[10px] font-bold text-ink-600">{label}</p>
          <p className="mt-8 text-[9px] text-ink-400">التوقيع / الختم · التاريخ</p>
        </div>
      ))}
    </section>
  );
}

function Thermal({ data }: { data: QuotationSheetData }) {
  const currency = data.documentCurrency ?? "SAR";
  const equivalent = sarEquivalent(data.total, currency, data.fxRateToSar);
  return (
    <div className="document-sheet mx-auto w-full max-w-[80mm] bg-white p-3 text-[10px] text-black">
      <div className="border-b-2 border-black pb-2 text-center">
        <p className="font-display text-base font-extrabold">{data.brand.appName}</p>
        <p className="font-bold">عرض سعر · {data.number}</p>
        <p className="font-mono" dir="ltr">{data.issueDate}</p>
      </div>
      <p className="mt-2 font-bold">إلى: {data.buyerName ?? "—"}</p>
      <table className="mt-2 w-full border-collapse">
        <thead><tr className="border-y border-black"><th className="py-1 text-right">الصنف</th><th>كم</th><th>السعر</th><th className="text-left">المجموع</th></tr></thead>
        <tbody>
          {data.lines.map((line, i) => (
            <tr key={`${line.code ?? line.name}-${i}`} className="border-b border-dashed border-black/40">
              <td className="py-1">{line.name}</td>
              <td className="text-center font-mono" dir="ltr">{Number(line.quantity).toLocaleString("en-US")}</td>
              <td className="text-center font-mono" dir="ltr">{money(line.unitPrice, currency)}</td>
              <td className="text-left font-mono" dir="ltr">{money(line.lineTotal, currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 space-y-0.5 border-t-2 border-black pt-2">
        <div className="flex justify-between"><span>قبل الضريبة</span><span dir="ltr" className="font-mono">{money(data.subtotal, currency)}</span></div>
        {data.discount > 0 && <div className="flex justify-between"><span>الخصم</span><span dir="ltr" className="font-mono">− {money(data.discount, currency)}</span></div>}
        <div className="flex justify-between"><span>الضريبة ({Math.round(data.vatRate * 100)}%)</span><span dir="ltr" className="font-mono">{money(data.vatAmount, currency)}</span></div>
        <div className="flex justify-between border-y-[3px] border-black py-1 text-xs font-black">
          <span>الإجمالي ({currency})</span><span dir="ltr" className="font-mono">{money(data.total, currency)}</span>
        </div>
        {equivalent !== null && <div className="flex justify-between text-[9px]"><span>المعادل بالريال</span><span dir="ltr" className="font-mono">{money(equivalent, "SAR")}</span></div>}
      </div>
      {data.notes && <p className="mt-2 whitespace-pre-line text-[9px]">{data.notes}</p>}
      {data.terms && <p className="mt-1 whitespace-pre-line text-[9px]">{data.terms}</p>}
      <p className="mt-2 border-t border-black pt-1 text-center text-[8px]">جاهزية للاختبار — غير معتمد رسمياً</p>
    </div>
  );
}

export function QuotationSheet({ data, variant = "a4" }: { data: QuotationSheetData; variant?: "a4" | "thermal" }) {
  if (variant === "thermal") return <Thermal data={data} />;
  return (
    <article className={cn("document-sheet mx-auto w-full max-w-[210mm] bg-white text-ink-900 shadow-hairline")}>
      <Identity data={data} />
      <div className="h-1 bg-brass-400" />
      <MetaGrid data={data} />
      <section className="grid gap-4 px-6 py-5 sm:grid-cols-2 sm:px-9">
        <PartyCard
          title="مُصدر العرض"
          name={data.sellerName}
          address={data.sellerAddress}
          extras={[data.sellerCity, data.sellerRegion, data.sellerPhone, data.sellerEmail]}
          vat={data.sellerVatNumber}
          cr={data.sellerCrNumber}
        />
        <PartyCard
          title="مقدَّم إلى"
          name={data.buyerName ?? "—"}
          address={data.buyerAddress}
          extras={[data.buyerCity, data.buyerPhone, data.buyerEmail]}
          vat={data.buyerVatNumber}
          cr={data.buyerCrNumber}
        />
      </section>
      <LineTable data={data} />
      <section className="grid items-start gap-5 px-6 py-5 sm:grid-cols-[1fr_320px] sm:px-9">
        <NotesAndTerms data={data} />
        <Totals data={data} />
      </section>
      <Signatures data={data} />
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-900/15 bg-paper-100 px-6 py-3 text-[9px] text-ink-500 sm:px-9">
        <span>جاهزية للاختبار — غير معتمد رسمياً</span>
        <span className="font-mono" dir="ltr">{data.number} · {data.issueDate}</span>
      </footer>
    </article>
  );
}
