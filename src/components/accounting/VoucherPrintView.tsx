"use client";

import type { SerializedVoucher } from "@/lib/accounting/vouchers";
import { accountKindLabel } from "@/lib/accounting/voucher-accounts";
import { formatCurrency, formatDateAr } from "@/lib/utils";

type Company = {
  name?: string;
  nameAr?: string | null;
  vatNumber?: string;
  crNumber?: string | null;
  address?: string | null;
  city?: string | null;
  region?: string | null;
};

export function VoucherPrintView({
  voucher,
  company,
}: {
  voucher: SerializedVoucher;
  company?: Company | null;
}) {
  const receipt = voucher.type === "RECEIPT";
  const title = receipt ? "سند قبض" : "سند صرف";
  const amount = Number(voucher.amount);

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 border border-ink-900/15 bg-paper-50 p-3 shadow-hairline">
        <p className="text-sm text-ink-600">
          معاينة السند <span className="font-mono font-bold" dir="ltr">{voucher.number}</span>
          {voucher.status === "CANCELLED" && <span className="mr-2 font-bold text-danger-600">— ملغي بقيد عكسي</span>}
        </p>
        <button type="button" onClick={() => window.print()} className="btn-primary">
          طباعة السند
        </button>
      </div>

      <div className="document-preview border border-ink-900/10 bg-paper-grid bg-grid p-4 sm:p-8">
        <article className="document-sheet mx-auto max-w-3xl border border-ink-900/25 bg-white p-8 text-ink-900 shadow-hairline">
          <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-ink-900 pb-4">
            <div>
              <p className="font-display text-xl font-extrabold">{company?.nameAr || company?.name || "مِعْيار"}</p>
              <p className="mt-1 text-xs text-ink-500">
                {company?.address}
                {company?.city ? `، ${company.city}` : ""}
                {company?.region ? `، ${company.region}` : ""}
              </p>
              <p className="mt-1 font-mono text-[11px]" dir="ltr">
                VAT: {company?.vatNumber || "—"} {company?.crNumber ? `| CR: ${company.crNumber}` : ""}
              </p>
            </div>
            <div className="text-left">
              <span className={receipt ? "stamp !border-success-500 !text-success-700" : "stamp !border-danger-500 !text-danger-700"}>
                {title}
              </span>
              <p className="mt-3 text-xs text-ink-500">رقم السند</p>
              <p className="font-mono text-base font-bold" dir="ltr">{voucher.number}</p>
            </div>
          </header>

          <section className="my-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="border border-ink-900/15 p-3">
              <p className="micro">التاريخ</p>
              <p className="mt-1 text-sm font-bold">{formatDateAr(voucher.date)}</p>
            </div>
            <div className="border border-ink-900/15 p-3">
              <p className="micro">الطرف</p>
              <p className="mt-1 text-sm font-bold">{voucher.partyName}</p>
            </div>
            <div className="border border-ink-900/15 p-3">
              <p className="micro">مصدر المبلغ</p>
              <p className="mt-1 text-sm font-bold">{accountKindLabel(voucher.accountKind)}</p>
            </div>
            <div className="border border-ink-900/15 p-3">
              <p className="micro">الفرع</p>
              <p className="mt-1 text-sm font-bold">{voucher.branch?.nameAr ?? voucher.branch?.name ?? "—"}</p>
            </div>
            <div className="border border-ink-900/15 p-3">
              <p className="micro">وسيلة الدفع</p>
              <p className="mt-1 text-sm font-bold">{methodLabel(voucher.method)}</p>
            </div>
          </section>

          <section className="sheet-frame">
            <table className="w-full text-sm">
              <thead className="border-b border-ink-900/15 bg-ink-50 text-right text-xs text-ink-500">
                <tr>
                  <th className="p-3">البيان</th>
                  <th className="p-3">الحساب</th>
                  <th className="p-3 text-left">مدين</th>
                  <th className="p-3 text-left">دائن</th>
                </tr>
              </thead>
              <tbody>
                {(voucher.journalEntry?.lines ?? []).map((line) => (
                  <tr key={line.lineNumber} className="border-b border-ink-900/10 last:border-0">
                    <td className="p-3">{line.description || "—"}</td>
                    <td className="p-3 font-mono text-xs" dir="ltr">
                      {line.accountCode} — {line.accountName}
                    </td>
                    <td className="p-3 text-left font-mono" dir="ltr">{line.debit ? line.debit.toFixed(2) : "—"}</td>
                    <td className="p-3 text-left font-mono" dir="ltr">{line.credit ? line.credit.toFixed(2) : "—"}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-ink-900 bg-ink-50">
                <tr>
                  <td className="p-3 font-bold" colSpan={2}>الإجمالي</td>
                  <td className="p-3 text-left font-mono font-bold" dir="ltr">{amount.toFixed(2)}</td>
                  <td className="p-3 text-left font-mono font-bold" dir="ltr">{amount.toFixed(2)}</td>
                </tr>
              </tfoot>
            </table>
          </section>

          <section className="mt-6 grid gap-4 sm:grid-cols-2">
            <div className="border border-ink-900/15 p-4">
              <p className="micro">المبلغ</p>
              <p className="mt-1 font-display text-lg font-extrabold">{formatCurrency(amount)}</p>
              {voucher.reference && <p className="mt-1 text-xs text-ink-500">المرجع: <span dir="ltr">{voucher.reference}</span></p>}
              {voucher.description && <p className="mt-1 text-xs text-ink-500">{voucher.description}</p>}
            </div>
            <div className="border border-ink-900/15 p-4">
              <p className="micro">القيد المحاسبي</p>
              <p className="mt-1 font-mono text-sm font-bold" dir="ltr">{voucher.journalEntry?.entryNumber ?? "—"}</p>
              {voucher.cancelReason && <p className="mt-1 text-xs text-danger-600">سبب الإلغاء: {voucher.cancelReason}</p>}
            </div>
          </section>

          <footer className="mt-10 grid gap-8 sm:grid-cols-2">
            <div className="border-t border-ink-900/30 pt-2 text-center text-xs text-ink-500">أمين الصندوق</div>
            <div className="border-t border-ink-900/30 pt-2 text-center text-xs text-ink-500">الطرف المعني</div>
          </footer>
        </article>
      </div>
    </div>
  );
}

function methodLabel(method: string) {
  const labels: Record<string, string> = {
    CASH: "نقدي",
    CARD: "بطاقة",
    BANK_TRANSFER: "تحويل بنكي",
    APPLE_PAY: "Apple Pay",
    OTHER: "أخرى",
  };
  return labels[method] ?? method;
}
