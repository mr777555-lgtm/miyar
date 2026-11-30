"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { VoucherPrintView } from "@/components/accounting/VoucherPrintView";
import { EmptyState, StatTile, StatusPill } from "@/components/ui/Primitives";
import { formatCurrency } from "@/lib/utils";
import type { SerializedVoucher } from "@/lib/accounting/vouchers";
import { accountKindLabel, matchesAccountKind } from "@/lib/accounting/voucher-accounts";

type Account = {
  id: string;
  code: string;
  name: string;
  nameAr: string | null;
  type: string;
  nature: string;
  isActive?: boolean;
};

type Customer = { id: string; name: string; nameAr: string | null };

type Company = {
  id: string;
  name: string;
  nameAr: string | null;
  vatNumber: string;
  crNumber: string | null;
  address: string | null;
  city: string | null;
  region: string | null;
};

type VoucherFilter = "ALL" | "RECEIPT" | "PAYMENT";

const typeLabel: Record<string, string> = { RECEIPT: "سند قبض", PAYMENT: "سند صرف" };
const methodLabel: Record<string, string> = {
  CASH: "نقدي",
  CARD: "بطاقة",
  BANK_TRANSFER: "تحويل بنكي",
  APPLE_PAY: "Apple Pay",
  OTHER: "أخرى",
};
const accountName = (account?: Pick<Account, "code" | "nameAr" | "name"> | null) =>
  account ? `${account.code} — ${account.nameAr ?? account.name}` : "—";

function newIdempotencyKey() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `voucher-${crypto.randomUUID()}`;
  }
  return `voucher-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export default function VouchersPage() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [vouchers, setVouchers] = useState<SerializedVoucher[]>([]);
  const [company, setCompany] = useState<Company | null>(null);
  const [filter, setFilter] = useState<VoucherFilter>("ALL");
  const [selected, setSelected] = useState<SerializedVoucher | null>(null);

  const [type, setType] = useState<"RECEIPT" | "PAYMENT">("RECEIPT");
  const [accountKind, setAccountKind] = useState<"CASH" | "BANK">("CASH");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [accountId, setAccountId] = useState("");
  const [counterAccountId, setCounterAccountId] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [partyName, setPartyName] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("CASH");
  const [reference, setReference] = useState("");
  const [description, setDescription] = useState("");

  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const cashAccounts = useMemo(
    () =>
      accounts.filter(
        (account) =>
          account.isActive !== false &&
          /^11/.test(account.code) &&
          matchesAccountKind(account, accountKind),
      ),
    [accounts, accountKind],
  );
  const counterAccounts = useMemo(
    () => accounts.filter((account) => account.isActive !== false && account.id !== accountId),
    [accounts, accountId],
  );
  const chosenCash = cashAccounts.find((account) => account.id === accountId);
  const chosenCounter = counterAccounts.find((account) => account.id === counterAccountId);
  const amountNumber = Number(amount || 0);
  const preview = useMemo(() => {
    const valid = amountNumber > 0 && Boolean(chosenCash) && Boolean(chosenCounter) && accountId !== counterAccountId;
    if (!valid) return null;
    return type === "RECEIPT"
      ? [
          { label: accountName(chosenCash), debit: amountNumber, credit: 0 },
          { label: accountName(chosenCounter), debit: 0, credit: amountNumber },
        ]
      : [
          { label: accountName(chosenCounter), debit: amountNumber, credit: 0 },
          { label: accountName(chosenCash), debit: 0, credit: amountNumber },
        ];
  }, [amountNumber, chosenCash, chosenCounter, accountId, counterAccountId, type]);

  const totals = useMemo(() => {
    const posted = vouchers.filter((voucher) => voucher.status === "POSTED");
    return {
      receipts: posted.filter((voucher) => voucher.type === "RECEIPT").reduce((sum, voucher) => sum + Number(voucher.amount), 0),
      payments: posted.filter((voucher) => voucher.type === "PAYMENT").reduce((sum, voucher) => sum + Number(voucher.amount), 0),
    };
  }, [vouchers]);

  async function load() {
    const query = filter === "ALL" ? "" : `?type=${filter}`;
    const [accountsRes, vouchersRes, customersRes, tenantsRes] = await Promise.all([
      fetch("/api/accounting/accounts").then((r) => r.json()).catch(() => ({})),
      fetch(`/api/accounting/vouchers${query}`).then((r) => r.json()).catch(() => ({})),
      fetch("/api/customers").then((r) => r.json()).catch(() => ({ customers: [] })),
      fetch("/api/tenants").then((r) => r.json()).catch(() => ({})),
    ]);
    setAccounts(accountsRes.accounts ?? []);
    setVouchers(vouchersRes.vouchers ?? []);
    setCustomers(customersRes.customers ?? []);
    const tenants: Company[] = tenantsRes.tenants ?? [];
    setCompany(
      tenants.find((tenant) => tenant.id === tenantsRes.activeTenantId) ?? tenants[0] ?? null,
    );
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

  useEffect(() => {
    if (!cashAccounts.some((account) => account.id === accountId)) {
      setAccountId(cashAccounts[0]?.id ?? "");
    }
  }, [accountId, cashAccounts]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!accountId || !counterAccountId) {
      setError("اختر الحساب المالي والحساب المقابل");
      return;
    }
    if (accountId === counterAccountId) {
      setError("يجب أن يختلف الحساب المقابل عن الحساب المالي");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/accounting/vouchers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type,
          accountKind,
          date,
          accountId,
          counterAccountId,
          customerId: customerId || null,
          partyName,
          amount: Number(amount),
          method,
          reference: reference || null,
          description: description || null,
          idempotencyKey: newIdempotencyKey(),
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error ?? "تعذّر حفظ السند");
        return;
      }
      setSelected(result as SerializedVoucher);
      setPartyName("");
      setAmount("");
      setReference("");
      setDescription("");
      setCustomerId("");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function cancelVoucher(voucher: SerializedVoucher) {
    if (voucher.status === "CANCELLED") return;
    const reason = window.prompt("سبب الإلغاء (اختياري):", "");
    if (reason === null) return;
    setError("");
    setBusy(true);
    try {
      const response = await fetch(`/api/accounting/vouchers/${voucher.id}/cancel`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error ?? "تعذّر إلغاء السند");
        return;
      }
      const cancelled = result.voucher as SerializedVoucher;
      setVouchers((prev) => prev.map((item) => (item.id === cancelled.id ? cancelled : item)));
      setSelected((prev) => (prev?.id === cancelled.id ? cancelled : prev));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="page-heading flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="h-2 w-2 bg-brass-400" />
            <span className="eyebrow">مِعْيار / المحاسبة</span>
            <span className="micro">— CASH VOUCHERS</span>
          </div>
          <h1 className="font-display text-[26px] font-extrabold tracking-tight text-ink-900">سندات القبض والصرف</h1>
          <p className="mt-1 text-sm text-ink-500">
            كل سند ينشئ قيداً متوازناً في نفس المعاملة، ويمكن إلغاؤه بقيد عكسي دون حذف الأصل.
          </p>
        </div>
        <StatusPill label="محاسبة" tone="info" />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile label="قبض مُرحَّل" value={formatCurrency(totals.receipts)} accent />
        <StatTile label="صرف مُرحَّل" value={formatCurrency(totals.payments)} />
        <StatTile label="عدد السندات المعروضة" value={vouchers.length} />
      </div>

      <form onSubmit={save} className="card space-y-5">
        <div className="flex flex-wrap items-center gap-3 border-b border-ink-900/10 pb-4">
          <span className="eyebrow">نوع السند</span>
          {(["RECEIPT", "PAYMENT"] as const).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setType(option)}
              className={`rounded-sm border px-5 py-2 text-sm font-bold transition ${
                type === option
                  ? "border-ink-900 bg-ink-900 text-paper-50"
                  : "border-ink-200 bg-paper-50 text-ink-600 hover:border-brass-300"
              }`}
            >
              {typeLabel[option]}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 border-b border-ink-900/10 pb-4">
          <span className="eyebrow">مصدر المبلغ</span>
          {(["CASH", "BANK"] as const).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setAccountKind(option)}
              className={`rounded-sm border px-5 py-2 text-sm font-bold transition ${
                accountKind === option
                  ? "border-brass-500 bg-brass-500 text-ink-900"
                  : "border-ink-200 bg-paper-50 text-ink-600 hover:border-brass-300"
              }`}
            >
              {accountKindLabel(option)}
            </button>
          ))}
          <span className="micro">مستقل عن نوع السند (قبض / صرف)</span>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <label className="label">التاريخ</label>
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </div>
          <div>
            <label className="label">الحساب المالي ({accountKindLabel(accountKind)})</label>
            <select className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)} required>
              <option value="">اختر الحساب</option>
              {cashAccounts.map((account) => (
                <option key={account.id} value={account.id}>{accountName(account)}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">الحساب المقابل</label>
            <select className="input" value={counterAccountId} onChange={(e) => setCounterAccountId(e.target.value)} required>
              <option value="">اختر الحساب</option>
              {counterAccounts.map((account) => (
                <option key={account.id} value={account.id}>{accountName(account)}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="label">العميل (اختياري)</label>
            <select
              className="input"
              value={customerId}
              onChange={(e) => {
                setCustomerId(e.target.value);
                const customer = customers.find((item) => item.id === e.target.value);
                if (customer) setPartyName(customer.nameAr ?? customer.name);
              }}
            >
              <option value="">بدون ربط بعميل</option>
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id}>{customer.nameAr ?? customer.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">اسم الطرف</label>
            <input
              className="input"
              value={partyName}
              onChange={(e) => setPartyName(e.target.value)}
              placeholder={type === "RECEIPT" ? "مَن استلمنا منه المبلغ" : "مَن دفعنا له المبلغ"}
              required
              maxLength={160}
            />
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <label className="label">المبلغ (ر.س)</label>
            <input
              className="input font-mono"
              type="number"
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              required
              dir="ltr"
            />
          </div>
          <div>
            <label className="label">وسيلة الدفع</label>
            <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
              {Object.entries(methodLabel).map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">رقم العملية / المرجع</label>
            <input className="input font-mono" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} dir="ltr" />
          </div>
        </div>

        <div>
          <label className="label">البيان</label>
          <textarea className="input min-h-[76px]" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} />
        </div>

        <div className="sheet-frame bg-ink-50/60 p-4">
          <p className="rule-label">معاينة القيد المحاسبي</p>
          {preview ? (
            <table className="w-full text-sm">
              <thead className="border-b border-ink-900/10 text-right text-xs text-ink-500">
                <tr><th className="p-2">الحساب</th><th className="p-2 text-left">مدين</th><th className="p-2 text-left">دائن</th></tr>
              </thead>
              <tbody>
                {preview.map((line, index) => (
                  <tr key={index} className="border-b border-ink-900/10 last:border-0">
                    <td className="p-2">{line.label}</td>
                    <td className="p-2 text-left font-mono" dir="ltr">{line.debit ? line.debit.toFixed(2) : "—"}</td>
                    <td className="p-2 text-left font-mono" dir="ltr">{line.credit ? line.credit.toFixed(2) : "—"}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-ink-900/20 font-bold">
                <tr><td className="p-2">الإجمالي</td><td className="p-2 text-left font-mono" dir="ltr">{amountNumber.toFixed(2)}</td><td className="p-2 text-left font-mono" dir="ltr">{amountNumber.toFixed(2)}</td></tr>
              </tfoot>
            </table>
          ) : (
            <p className="text-xs text-ink-400">أدخل المبلغ واختر الحسابين لعرض القيد المتوازن.</p>
          )}
        </div>

        {error && <p className="text-sm font-bold text-danger-600">{error}</p>}
        <button className="btn-primary" disabled={busy || !preview}>
          {busy ? "جارٍ الحفظ..." : `حفظ ${typeLabel[type]}`}
        </button>
      </form>

      <div className="card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-extrabold">سجل السندات</h2>
          <select
            className="input w-auto py-2 text-xs"
            value={filter}
            onChange={(e) => setFilter(e.target.value as VoucherFilter)}
          >
            <option value="ALL">كل السندات</option>
            <option value="RECEIPT">سندات القبض</option>
            <option value="PAYMENT">سندات الصرف</option>
          </select>
        </div>

        {vouchers.length === 0 ? (
          <EmptyState title="لا توجد سندات" hint="أنشئ أول سند قبض أو صرف ليظهر هنا وليُدرج في ميزان المراجعة." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b text-right text-slate-500">
                <tr>
                  <th className="p-2">الرقم</th>
                  <th className="p-2">النوع</th>
                  <th className="p-2">المصدر</th>
                  <th className="p-2">الفرع</th>
                  <th className="p-2">التاريخ</th>
                  <th className="p-2">الطرف</th>
                  <th className="p-2">الحساب المقابل</th>
                  <th className="p-2">المبلغ</th>
                  <th className="p-2">القيد</th>
                  <th className="p-2">الحالة</th>
                  <th className="p-2">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {vouchers.map((voucher) => (
                  <tr key={voucher.id} className="border-b last:border-0">
                    <td className="p-2 font-mono" dir="ltr">{voucher.number}</td>
                    <td className="p-2">{typeLabel[voucher.type]}</td>
                    <td className="p-2">{accountKindLabel(voucher.accountKind)}</td>
                    <td className="p-2 text-xs">{voucher.branch?.nameAr ?? voucher.branch?.name ?? "—"}</td>
                    <td className="p-2">{voucher.date}</td>
                    <td className="p-2">{voucher.partyName}</td>
                    <td className="p-2 text-xs text-ink-500">{accountName(voucher.counterAccount)}</td>
                    <td className="p-2 font-mono" dir="ltr">{Number(voucher.amount).toFixed(2)}</td>
                    <td className="p-2 font-mono text-xs" dir="ltr">{voucher.journalEntry?.entryNumber ?? "—"}</td>
                    <td className="p-2">
                      <StatusPill
                        label={voucher.status === "POSTED" ? "مرحَّل" : "ملغي"}
                        tone={voucher.status === "POSTED" ? "success" : "danger"}
                      />
                    </td>
                    <td className="p-2">
                      <div className="flex gap-2">
                        <button type="button" className="btn-soft px-2 py-1 text-xs" onClick={() => setSelected(voucher)}>طباعة</button>
                        <button
                          type="button"
                          className="btn-soft px-2 py-1 text-xs disabled:opacity-40"
                          disabled={busy || voucher.status === "CANCELLED"}
                          onClick={() => void cancelVoucher(voucher)}
                        >
                          إلغاء
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selected && (
        <div className="space-y-3">
          <button type="button" className="btn-soft no-print text-xs" onClick={() => setSelected(null)}>إخفاء المعاينة</button>
          <VoucherPrintView voucher={selected} company={company} />
        </div>
      )}
    </div>
  );
}
