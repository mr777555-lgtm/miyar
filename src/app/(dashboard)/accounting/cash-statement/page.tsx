"use client";

import { useEffect, useMemo, useState } from "react";
import { EmptyState, StatTile, StatusPill } from "@/components/ui/Primitives";
import { accountKindLabel } from "@/lib/accounting/voucher-accounts";
import type { CashStatement, CashStatementEntry } from "@/lib/accounting/cash-statement";
import { formatCurrency, formatDateAr, round2 } from "@/lib/utils";

type Branch = { id: string; name: string; nameAr: string | null; code: string };
type StatementUser = {
  id: string;
  name: string;
  email: string;
  role: string;
  branchId: string | null;
  isActive: boolean;
};
type Company = {
  nameAr?: string | null;
  name?: string;
  vatNumber?: string;
  crNumber?: string | null;
  address?: string | null;
  city?: string | null;
  region?: string | null;
};

const sourceLabel: Record<CashStatementEntry["source"], string> = {
  VOUCHER: "سند",
  INVOICE: "فاتورة",
};
const voucherTypeLabel: Record<string, string> = { RECEIPT: "قبض", PAYMENT: "صرف" };
const methodLabel: Record<string, string> = {
  CASH: "نقدي",
  CARD: "بطاقة",
  BANK_TRANSFER: "تحويل بنكي",
  APPLE_PAY: "Apple Pay",
  OTHER: "أخرى",
};
const branchLabel = (branch?: Pick<Branch, "nameAr" | "name" | "code"> | null) =>
  branch ? `${branch.nameAr ?? branch.name} (${branch.code})` : "—";

function currentDay() {
  return new Date().toISOString().slice(0, 10);
}

function firstOfYear() {
  return `${currentDay().slice(0, 4)}-01-01`;
}

export default function CashStatementPage() {
  const [from, setFrom] = useState(firstOfYear);
  const [to, setTo] = useState(currentDay);
  const [branchId, setBranchId] = useState("");
  const [userId, setUserId] = useState("");
  const [accountKind, setAccountKind] = useState<"CASH" | "BANK">("CASH");
  const [branches, setBranches] = useState<Branch[]>([]);
  const [users, setUsers] = useState<StatementUser[]>([]);
  const [current, setCurrent] = useState<{ userId: string; branchId: string | null } | null>(null);
  const [company, setCompany] = useState<Company | null>(null);
  const [statement, setStatement] = useState<CashStatement | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        const response = await fetch("/api/accounting/cash-context");
        const data = await response.json();
        if (!response.ok) {
          setError(data.error ?? "تعذّر تحميل سياق الكشف");
          return;
        }
        setBranches(data.branches ?? []);
        setUsers(data.users ?? []);
        setCurrent(data.current ?? null);
        setCompany(data.company ?? null);
      } catch {
        setError("تعذّر الاتصال بالخادم");
      }
    })();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      setError("");
      const query = new URLSearchParams({ from, to, accountKind });
      if (branchId) query.set("branchId", branchId);
      if (userId) query.set("userId", userId);
      try {
        const response = await fetch(`/api/accounting/cash-statement?${query.toString()}`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setError(data.error ?? "تعذّر تحميل الكشف");
          return;
        }
        setStatement(data as CashStatement);
      } catch {
        // طلب أُلغي لأن المستخدم غيّر الفلتر — تجاهله حتى لا تظهر نتيجة قديمة.
        if (controller.signal.aborted) return;
        setError("تعذّر الاتصال بالخادم");
      }
    })();
    return () => controller.abort();
  }, [from, to, branchId, userId, accountKind]);

  const rows = useMemo(() => {
    let running = statement?.opening ?? 0;
    return (statement?.entries ?? []).map((entry) => {
      running = round2(running + entry.signedAmount);
      return { ...entry, balance: running };
    });
  }, [statement]);

  const scope = useMemo(() => {
    const branch = branches.find((item) => item.id === branchId);
    const user = users.find((item) => item.id === userId);
    return {
      branch: branch ? branchLabel(branch) : "كل الفروع",
      user: user ? user.name : "كل المستخدمين",
    };
  }, [branchId, userId, branches, users]);

  const branchOptions = useMemo(() => {
    if (current?.branchId && branches.some((item) => item.id === current.branchId)) {
      const own = branches.filter((item) => item.id === current.branchId);
      const rest = branches.filter((item) => item.id !== current.branchId);
      return [...own, ...rest];
    }
    return branches;
  }, [branches, current]);

  return (
    <div className="space-y-6">
      <div className="page-heading flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="h-2 w-2 bg-brass-400" />
            <span className="eyebrow">مِعْيار / المحاسبة</span>
            <span className="micro">— CASH STATEMENT</span>
          </div>
          <h1 className="font-display text-[26px] font-extrabold tracking-tight text-ink-900">كشف حساب الصندوق والبنك</h1>
          <p className="mt-1 text-sm text-ink-500">
            كشف مستقل لكل فرع ولكل مستخدم، مع فصل مصدر النقد بين الصندوق والحساب البنكي.
          </p>
        </div>
        <StatusPill label={accountKindLabel(accountKind)} tone="info" />
      </div>

      <div className="card space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[150px] flex-1">
            <label className="label">من</label>
            <input className="input font-mono" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="min-w-[150px] flex-1">
            <label className="label">إلى</label>
            <input className="input font-mono" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <div className="min-w-[180px] flex-1">
            <label className="label">الفرع</label>
            <select className="input" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              <option value="">كل الفروع</option>
              {branchOptions.map((branch) => (
                <option key={branch.id} value={branch.id}>{branchLabel(branch)}</option>
              ))}
            </select>
            {current?.branchId && (
              <button
                type="button"
                className="mt-1 text-[11px] font-bold text-brass-700 underline"
                onClick={() => setBranchId(current.branchId ?? "")}
              >
                فرعي الحالي
              </button>
            )}
          </div>
          <div className="min-w-[190px] flex-1">
            <label className="label">المستخدم / الكاشير</label>
            <select className="input" value={userId} onChange={(e) => setUserId(e.target.value)}>
              <option value="">كل المستخدمين</option>
              {users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.name} — {user.email}
                </option>
              ))}
            </select>
            {current?.userId && (
              <button
                type="button"
                className="mt-1 text-[11px] font-bold text-brass-700 underline"
                onClick={() => setUserId(current.userId)}
              >
                حسابي الحالي
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-ink-900/10 pt-4">
          <span className="eyebrow">مصدر المبلغ</span>
          {(["CASH", "BANK"] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => setAccountKind(kind)}
              className={`rounded-sm border px-5 py-2 text-sm font-bold transition ${
                accountKind === kind
                  ? "border-ink-900 bg-ink-900 text-paper-50"
                  : "border-ink-200 bg-paper-50 text-ink-600 hover:border-brass-300"
              }`}
            >
              {accountKindLabel(kind)}
            </button>
          ))}
          <span className="micro">السندات تُقرأ من نوع المصدر؛ مدفوعات الفواتير تُصنَّف من وسيلة الدفع.</span>
        </div>
      </div>

      {error && <p className="text-sm font-bold text-danger-600">{error}</p>}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <StatTile label="الرصيد الافتتاحي" value={formatCurrency(statement?.opening ?? 0)} />
        <StatTile label="وارد" value={formatCurrency(statement?.inflow ?? 0)} accent />
        <StatTile label="صادر" value={formatCurrency(statement?.outflow ?? 0)} />
        <StatTile label="صافي الفترة" value={formatCurrency(statement?.net ?? 0)} />
        <StatTile label="الرصيد الختامي" value={formatCurrency(statement?.closing ?? 0)} accent />
      </div>

      <div className="sheet-frame bg-ink-50/60 p-4 text-xs leading-relaxed text-ink-600">
        <p className="rule-label mb-2">قواعد الاحتساب</p>
        <ul className="list-disc space-y-1 pe-5">
          <li>الرصيد الافتتاحي هو مجموع كل الحركات السابقة لنفس النطاق؛ لا توجد حالية رصيد افتتاحي مستقلة بعد.</li>
          <li>تُدرج السندات المُرحَّلة فقط؛ السندات الملغية وقيدها العكسي مستبعدة من الرصيد.</li>
          <li>من مدفوعات الفواتير: النقدي → صندوق، والتحويل البنكي → بنك. البطاقة وApple Pay وOTHER مستبعدة لحين ربطها بحساب مالي.</li>
          <li>النطاق الحالي: {scope.branch} · {scope.user} · {accountKindLabel(accountKind)}.</li>
        </ul>
      </div>

      <div className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-extrabold">حركات الكشف</h2>
            <p className="micro">
              {statement?.totalCount ?? 0} حركة في الفترة
              {statement?.truncated ? " — عرض أول 2,000 حركة فقط" : ""}
            </p>
          </div>
          <button type="button" className="btn-soft no-print text-xs" onClick={() => window.print()}>
            طباعة الكشف
          </button>
        </div>

        {rows.length === 0 ? (
          <EmptyState
            title="لا توجد حركات في هذا النطاق"
            hint="جرّب توسيع المدى الزمني أو اختيار فرع/مستخدم آخر، أو بدّل بين الصندوق والبنك."
          />
        ) : (
          <div className="document-preview bg-paper-grid bg-grid">
            <article className="document-sheet mx-auto max-w-6xl border border-ink-900/15 bg-white p-6 text-ink-900">
              <header className="mb-5 flex flex-wrap items-start justify-between gap-4 border-b-2 border-ink-900 pb-4">
                <div>
                  <p className="font-display text-lg font-extrabold">
                    {company?.nameAr || company?.name || "مِعْيار"}
                  </p>
                  <p className="mt-1 text-[11px] text-ink-500">
                    {company?.address}
                    {company?.city ? `، ${company.city}` : ""}
                    {company?.region ? `، ${company.region}` : ""}
                  </p>
                  <p className="mt-1 font-mono text-[10px]" dir="ltr">
                    VAT: {company?.vatNumber || "—"} {company?.crNumber ? `| CR: ${company.crNumber}` : ""}
                  </p>
                </div>
                <div className="text-left">
                  <h3 className="font-display text-xl font-extrabold">
                    كشف {accountKindLabel(accountKind)}
                  </h3>
                  <p className="mt-1 text-xs text-ink-500">
                    {scope.branch} · {scope.user}
                  </p>
                  <p className="mt-1 font-mono text-xs" dir="ltr">
                    {from} → {to}
                  </p>
                </div>
              </header>

              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b border-ink-900/20 bg-ink-50 text-right text-xs text-ink-500">
                    <tr>
                      <th className="p-2">التاريخ</th>
                      <th className="p-2">المرجع</th>
                      <th className="p-2">المصدر</th>
                      <th className="p-2">الطرف</th>
                      <th className="p-2">الفرع</th>
                      <th className="p-2">المستخدم</th>
                      <th className="p-2">الوسيلة</th>
                      <th className="p-2 text-left">وارد</th>
                      <th className="p-2 text-left">صادر</th>
                      <th className="p-2 text-left">الرصيد</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-ink-900/10 bg-brass-50/40 font-bold">
                      <td className="p-2" colSpan={7}>رصيد افتتاحي</td>
                      <td className="p-2 text-left font-mono" dir="ltr">—</td>
                      <td className="p-2 text-left font-mono" dir="ltr">—</td>
                      <td className="p-2 text-left font-mono" dir="ltr">{formatCurrency(statement?.opening ?? 0)}</td>
                    </tr>
                    {rows.map((row) => (
                      <tr key={`${row.source}-${row.id}`} className="border-b border-ink-900/10 last:border-0">
                        <td className="p-2 whitespace-nowrap">{formatDateAr(row.date)}</td>
                        <td className="p-2 font-mono text-xs" dir="ltr">
                          {row.reference}
                          {row.voucherType && (
                            <span className="ms-1 font-sans text-ink-400">({voucherTypeLabel[row.voucherType]})</span>
                          )}
                        </td>
                        <td className="p-2">{sourceLabel[row.source]}</td>
                        <td className="p-2">{row.partyName}</td>
                        <td className="p-2 text-xs">{row.branchName ?? "—"}</td>
                        <td className="p-2 text-xs">{row.userName ?? "—"}</td>
                        <td className="p-2 text-xs">{row.method ? methodLabel[row.method] ?? row.method : "—"}</td>
                        <td className="p-2 text-left font-mono" dir="ltr">
                          {row.direction === "IN" ? row.amount.toFixed(2) : "—"}
                        </td>
                        <td className="p-2 text-left font-mono" dir="ltr">
                          {row.direction === "OUT" ? row.amount.toFixed(2) : "—"}
                        </td>
                        <td className="p-2 text-left font-mono font-bold" dir="ltr">{row.balance.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t-2 border-ink-900 bg-ink-50 font-bold">
                    <tr>
                      <td className="p-2" colSpan={7}>الإجمالي / الرصيد الختامي</td>
                      <td className="p-2 text-left font-mono" dir="ltr">{formatCurrency(statement?.inflow ?? 0)}</td>
                      <td className="p-2 text-left font-mono" dir="ltr">{formatCurrency(statement?.outflow ?? 0)}</td>
                      <td className="p-2 text-left font-mono" dir="ltr">{formatCurrency(statement?.closing ?? 0)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <footer className="mt-8 grid gap-8 sm:grid-cols-2">
                <div className="border-t border-ink-900/30 pt-2 text-center text-xs text-ink-500">أمين الصندوق / الفرع</div>
                <div className="border-t border-ink-900/30 pt-2 text-center text-xs text-ink-500">المراجع المحاسبي</div>
              </footer>
            </article>
          </div>
        )}
      </div>
    </div>
  );
}
