"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { formatCurrency } from "@/lib/utils";

type Session = {
  id: string;
  number: string;
  status: "OPEN" | "CLOSED";
  businessDate: string;
  openedAt: string;
  closedAt: string | null;
  expectedClosing: string | null;
  declaredCash: string | null;
  difference: string | null;
  differenceReason: string | null;
  fingerprint: string | null;
};

type Statement = {
  opening: number;
  inflow: number;
  outflow: number;
  net: number;
  closing: number;
  totalCount: number;
  entries: unknown[];
  truncated: boolean;
};

type CurrentData = { date: string; session: Session | null; statement: Statement };
type CloseResult = {
  session: Session;
  statement: Omit<Statement, "entries" | "truncated">;
  fingerprintValid: boolean;
};

export default function ClosePosSessionPage() {
  const [data, setData] = useState<CurrentData | null>(null);
  const [result, setResult] = useState<CloseResult | null>(null);
  const [verified, setVerified] = useState<boolean | null>(null);
  const [verifyError, setVerifyError] = useState("");
  const [declared, setDeclared] = useState("");
  const [reason, setReason] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/pos/sessions");
    const payload = await res.json();
    if (!res.ok) {
      setError(payload.error ?? "تعذّر تحميل الجلسة");
      return;
    }
    setData(payload as CurrentData);
    if (payload.session?.status === "CLOSED") {
      setResult({ session: payload.session, statement: payload.statement, fingerprintValid: true });
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!result?.session?.id) return;
    setVerified(null);
    setVerifyError("");
    fetch(`/api/pos/sessions/${result.session.id}`)
      .then(async (r) => {
        if (!r.ok) throw new Error("verify failed");
        return r.json();
      })
      .then((payload) => setVerified(payload.fingerprintValid === true))
      .catch(() => setVerifyError("تعذّر التحقق من البصمة"));
  }, [result?.session?.id]);

  async function openSession() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/pos/sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error ?? "تعذّر فتح الجلسة");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر فتح الجلسة");
    } finally {
      setBusy(false);
    }
  }

  async function closeSession() {
    if (!data?.session) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/pos/sessions/${data.session.id}/close`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          password,
          declaredCash: Number(declared),
          differenceReason: reason || undefined,
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error ?? "تعذّر ختام الجلسة");
      setResult(payload as CloseResult);
      setPassword("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر ختام الجلسة");
    } finally {
      setBusy(false);
    }
  }

  const statement = data?.statement;
  const receivable = result ? Number(result.statement.closing) : statement?.closing ?? 0;
  const counted = result ? Number(result.session.declaredCash ?? 0) : Number(declared || 0);
  const difference = Number.isFinite(counted) ? counted - receivable : 0;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">ختام جلسة الكاشير</h1>
          <p className="mt-1 text-sm text-slate-500">
            إقرار بالعدّ الفعلي مقابل كشف الصندوق المحسوب، بتوقيع كلمة المرور وبصمة HMAC.
          </p>
        </div>
        <Link className="btn-soft" href="/pos">العودة لنقاط البيع</Link>
      </div>

      {error && <p className="rounded border border-danger-300 bg-danger-50 p-3 text-sm text-danger-700">{error}</p>}

      {!result && data && !data.session && (
        <section className="card space-y-3">
          <p className="text-sm">لا توجد جلسة مفتوحة لهذا اليوم في فرعك.</p>
          <button className="btn-primary" type="button" onClick={() => void openSession()} disabled={busy}>
            {busy ? "جارٍ الفتح…" : "فتح جلسة اليوم"}
          </button>
        </section>
      )}

      {!result && data?.session?.status === "OPEN" && statement && (
        <section className="card space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="bg-paper-50 p-3">
              <p className="eyebrow">رقم الجلسة</p>
              <p className="mt-1 font-mono text-sm" dir="ltr">{data.session.number}</p>
            </div>
            <div className="bg-paper-50 p-3">
              <p className="eyebrow">يوم العمل</p>
              <p className="mt-1 font-mono text-sm" dir="ltr">{data.session.businessDate}</p>
            </div>
          </div>

          <div>
            <h2 className="eyebrow mb-2 !text-link-700">كشف الصندوق المحسوب</h2>
            <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ["الرصيد الافتتاحي", statement.opening],
                ["وارد", statement.inflow],
                ["صادر", statement.outflow],
                ["الرصيد المتوقع", statement.closing],
              ].map(([label, value]) => (
                <div key={String(label)} className="border border-slate-200 p-3">
                  <dt className="text-[11px] text-slate-500">{label}</dt>
                  <dd className="mt-1 font-semibold">{formatCurrency(Number(value))}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-2 text-[11px] text-slate-500">
              عدد الحركات: {statement.totalCount} {statement.truncated ? "— العرض مقتطع" : ""}
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-bold">
              <span>العدّ الفعلي للنقد</span>
              <input
                className="input"
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                value={declared}
                onChange={(e) => setDeclared(e.target.value)}
                placeholder="0.00"
              />
            </label>
            <label className="space-y-1 text-xs font-bold">
              <span>كلمة المرور للتوقيع</span>
              <input
                className="input"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          </div>

          {difference !== 0 && (
            <label className="block space-y-1 text-xs font-bold">
              <span>سبب الفرق ({formatCurrency(difference)})</span>
              <input
                className="input"
                maxLength={300}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="اكتب سبب الفرق قبل الختام"
              />
            </label>
          )}

          <button className="btn-primary" type="button" onClick={() => void closeSession()} disabled={busy || !declared || !password}>
            {busy ? "جارٍ الختام…" : "توقيع وإغلاق الجلسة"}
          </button>
        </section>
      )}

      {result && (
        <section className="document-preview card space-y-4">
          <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
            <div>
              <p className="eyebrow">إقرار ختام جلسة كاشير</p>
              <h2 className="mt-1 font-mono text-xl font-bold" dir="ltr">{result.session.number}</h2>
            </div>
            <span className="rounded border border-success-600 px-2 py-1 text-xs font-bold text-success-700">مُختَمة</span>
          </div>
          <dl className="grid gap-2 sm:grid-cols-2">
            <div><dt className="text-[11px] text-slate-500">يوم العمل</dt><dd className="font-mono" dir="ltr">{result.session.businessDate}</dd></div>
            <div><dt className="text-[11px] text-slate-500">وقت الختام</dt><dd className="font-mono" dir="ltr">{result.session.closedAt}</dd></div>
            <div><dt className="text-[11px] text-slate-500">رصيد الكشف</dt><dd>{formatCurrency(Number(result.statement.closing))}</dd></div>
            <div><dt className="text-[11px] text-slate-500">العدّ المُقرَّب</dt><dd>{formatCurrency(Number(result.session.declaredCash ?? 0))}</dd></div>
            <div><dt className="text-[11px] text-slate-500">الفرق</dt><dd>{formatCurrency(Number(result.session.difference ?? 0))}</dd></div>
            <div><dt className="text-[11px] text-slate-500">حركات الكشف</dt><dd>{result.statement.totalCount}</dd></div>
          </dl>
          {result.session.differenceReason && (
            <p className="rounded bg-warning-50 p-2 text-xs text-warning-900">سبب الفرق: {result.session.differenceReason}</p>
          )}
          <div className="border-t border-slate-200 pt-3">
            <p className="eyebrow">بصمة HMAC-SHA256</p>
            <p className="mt-1 break-all font-mono text-[11px]" dir="ltr">{result.session.fingerprint}</p>
            <p className="mt-1 text-[11px] text-slate-500">التحقق عند القراءة: {verifyError
              ? verifyError
              : verified === null
                ? "جارٍ التحقق…"
                : verified
                  ? "سليم ✅"
                  : "البصمة غير سليمة ⚠️"}</p>
          </div>
          <div className="no-print flex gap-2">
            <button className="btn-primary" type="button" onClick={() => window.print()}>طباعة الإقرار</button>
            <Link className="btn-soft" href="/pos">العودة لنقاط البيع</Link>
          </div>
        </section>
      )}
    </div>
  );
}
