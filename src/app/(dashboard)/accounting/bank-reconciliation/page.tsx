"use client";

import { useEffect, useMemo, useState } from "react";
import { EmptyState, StatTile, StatusPill } from "@/components/ui/Primitives";
import { formatCurrency, formatDateAr } from "@/lib/utils";

type BankAccount = { id: string; code: string; name: string; nameAr: string | null };
type MatchSuggestion = {
  voucherId: string;
  voucherNumber: string;
  date: string;
  partyName: string;
  score: number;
  reasons: string[];
};
type BankLine = {
  id: string;
  lineNumber: number;
  bookingDate: string;
  description: string;
  amount: number;
  reference: string | null;
  currency: string;
  status: "UNMATCHED" | "MATCHED" | "IGNORED";
  ignoreReason: string | null;
  matchedAt: string | null;
  matchedBy: string | null;
  matchedVoucher: { id: string; number: string; date: string; partyName: string; amount: number; type: string } | null;
};
type BankStatement = {
  id: string;
  accountId: string;
  account: string;
  periodFrom: string;
  periodTo: string;
  reference: string | null;
  status: "IMPORTED" | "RECONCILED" | "CANCELLED";
  notes: string | null;
  importedBy: string;
  createdAt: string;
  totals: { inflow: number; outflow: number; net: number; matched: number; unmatched: number; ignored: number; unmatchedNet: number };
  lines: BankLine[];
};
type ParsedRow = {
  lineNumber: number;
  bookingDate: string;
  description: string;
  amount: number;
  reference: string | null;
  currency: string;
};

const statusLabel: Record<BankStatement["status"] | BankLine["status"], string> = {
  IMPORTED: "قيد المطابقة",
  RECONCILED: "مُقرّر",
  CANCELLED: "مُلغى",
  UNMATCHED: "بانتظار المطابقة",
  MATCHED: "مطابق",
  IGNORED: "مُستبعد",
};

function today() {
  return new Date().toISOString().slice(0, 10);
}

export default function BankReconciliationPage() {
  const [statements, setStatements] = useState<BankStatement[]>([]);
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState<BankStatement | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showImport, setShowImport] = useState(false);

  const [accountId, setAccountId] = useState("");
  const [periodFrom, setPeriodFrom] = useState(today().slice(0, 8) + "01");
  const [periodTo, setPeriodTo] = useState(today());
  const [reference, setReference] = useState("");
  const [csvText, setCsvText] = useState("");
  const [parsed, setParsed] = useState<{ rows: ParsedRow[]; errors: { line: number; message: string }[]; warnings: string[] } | null>(null);

  const [activeLineId, setActiveLineId] = useState("");
  const [suggestions, setSuggestions] = useState<MatchSuggestion[]>([]);
  const [chosenVoucherId, setChosenVoucherId] = useState("");
  const [ignoreReason, setIgnoreReason] = useState("");
  const [finalNotes, setFinalNotes] = useState("");

  async function loadList() {
    setError("");
    try {
      const response = await fetch("/api/accounting/bank-statements");
      const data = await response.json();
      if (!response.ok) {
        setError(data.error ?? "تعذّر تحميل الكشوف");
        return;
      }
      setStatements(data.statements ?? []);
      setAccounts(data.accounts ?? []);
      setAccountId((current) => current || data.accounts?.[0]?.id || "");
    } catch {
      setError("تعذّر الاتصال بالخادم");
    }
  }

  useEffect(() => {
    void loadList();
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`/api/accounting/bank-statements/${selectedId}`, { signal: controller.signal });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setError(data.error ?? "تعذّر تحميل الكشف");
          return;
        }
        setDetail(data.statement);
        setActiveLineId("");
        setSuggestions([]);
        setFinalNotes(data.statement?.notes ?? "");
      } catch {
        if (!controller.signal.aborted) setError("تعذّر الاتصال بالخادم");
      }
    })();
    return () => controller.abort();
  }, [selectedId]);

  async function send(url: string, method: string, body: unknown) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error ?? "تعذّر إكمال العملية");
        return null;
      }
      return data;
    } catch {
      setError("تعذّر الاتصال بالخادم");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function parseCsv() {
    const data = await send("/api/accounting/bank-statements/parse", "POST", { text: csvText });
    if (data) setParsed(data);
  }

  async function importStatement() {
    if (!parsed || parsed.errors.length > 0 || parsed.rows.length === 0) return;
    const data = await send("/api/accounting/bank-statements", "POST", {
      accountId,
      periodFrom,
      periodTo,
      reference: reference || null,
      rows: parsed.rows.map((row) => ({ ...row, reference: row.reference ?? null })),
      idempotencyKey: `bank-import-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    });
    if (data) {
      setShowImport(false);
      setCsvText("");
      setParsed(null);
      await loadList();
      setSelectedId(data.id);
    }
  }

  async function loadSuggestions(lineId: string) {
    setActiveLineId(lineId);
    setChosenVoucherId("");
    setSuggestions([]);
    const data = await send(`/api/accounting/bank-statements/${selectedId}?lineId=${lineId}`, "GET", undefined);
    if (data) setSuggestions(data.suggestions ?? []);
  }

  async function applyLineAction(action: "match" | "unmatch" | "ignore", lineId: string, body: unknown) {
    const data = await send(`/api/accounting/bank-statements/${selectedId}/lines/${lineId}/${action}`, "POST", body);
    if (data) {
      setDetail(data);
      setActiveLineId("");
      setSuggestions([]);
      setIgnoreReason("");
    }
  }

  async function finalize() {
    const data = await send(`/api/accounting/bank-statements/${selectedId}/finalize`, "POST", { notes: finalNotes || null });
    if (data) {
      setDetail(data);
      await loadList();
    }
  }

  async function cancelStatement() {
    const reason = window.prompt("سبب إلغاء الكشف (5 أحرف على الأقل)");
    if (!reason) return;
    const data = await send(`/api/accounting/bank-statements/${selectedId}/cancel`, "POST", { reason });
    if (data) {
      setDetail(data);
      await loadList();
    }
  }

  const selected = useMemo(() => statements.find((item) => item.id === selectedId) ?? null, [statements, selectedId]);
  const editable = detail?.status === "IMPORTED";
  const canConfirm = detail?.lines.some((line) => line.status === "UNMATCHED") ?? false;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="eyebrow">المحاسبة والتقارير</p>
          <h1 className="font-display text-2xl font-extrabold">التسوية البنكية</h1>
          <p className="micro mt-1">
            استيراد كشف البنك ومطابقة سطوره بالسندات؛ المطابقة النهائية تتطلب تأكيداً بشرياً ولا تُنشئ قيداً جديداً.
          </p>
        </div>
        <button type="button" className="btn-primary no-print" onClick={() => setShowImport((value) => !value)}>
          {showImport ? "إغلاق الاستيراد" : "استيراد كشف بنك"}
        </button>
      </header>

      {error && <p className="text-sm font-bold text-danger-600">{error}</p>}

      {showImport && (
        <section className="card space-y-4">
          <h2 className="font-display text-lg font-extrabold">كشف جديد</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="label">الحساب البنكي</label>
              <select className="input" value={accountId} onChange={(event) => setAccountId(event.target.value)}>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.code} — {account.nameAr || account.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">من</label>
              <input className="input font-mono" type="date" value={periodFrom} onChange={(event) => setPeriodFrom(event.target.value)} />
            </div>
            <div>
              <label className="label">إلى</label>
              <input className="input font-mono" type="date" value={periodTo} onChange={(event) => setPeriodTo(event.target.value)} />
            </div>
            <div>
              <label className="label">مرجع الكشف (اختياري)</label>
              <input className="input" value={reference} maxLength={120} onChange={(event) => setReference(event.target.value)} />
            </div>
          </div>
          <div>
            <label className="label">ملف CSV أو انسخ محتواه</label>
            <textarea
              className="input min-h-[130px] font-mono text-xs"
              dir="ltr"
              value={csvText}
              placeholder="التاريخ,البيان,المبلغ,المرجع,العملة"
              onChange={(event) => setCsvText(event.target.value)}
            />
            <p className="micro mt-1">
              الأعمدة المقبولة: تاريخ، بيان، مبلغ (أو مدين/دائن)، مرجع، عملة. العملة تُحفظ للعلم دون أي تحويل.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn-soft text-xs" disabled={busy || !csvText.trim()} onClick={() => void parseCsv()}>
              معاينة الصفوف
            </button>
            <button
              type="button"
              className="btn-primary text-xs"
              disabled={busy || !parsed || parsed.errors.length > 0 || parsed.rows.length === 0 || !accountId}
              onClick={() => void importStatement()}
            >
              استيراد {parsed?.rows.length ?? 0} سطر
            </button>
          </div>
          {parsed && (
            <div className="sheet-frame bg-ink-50/60 p-3 text-xs">
              <p className="rule-label mb-2">نتيجة المعاينة</p>
              {parsed.errors.length > 0 && (
                <ul className="mb-2 list-disc space-y-1 pe-5 text-danger-600">
                  {parsed.errors.slice(0, 10).map((item) => <li key={item.line}>سطر {item.line}: {item.message}</li>)}
                </ul>
              )}
              {parsed.warnings.map((warning) => <p key={warning} className="text-warning-700">• {warning}</p>)}
              {parsed.rows.length > 0 && (
                <div className="mt-2 max-h-56 overflow-auto">
                  <table className="w-full text-right">
                    <thead className="border-b border-ink-900/20 text-ink-500">
                      <tr><th className="p-1">#</th><th className="p-1">التاريخ</th><th className="p-1">البيان</th><th className="p-1">المبلغ</th></tr>
                    </thead>
                    <tbody>
                      {parsed.rows.slice(0, 100).map((row) => (
                        <tr key={row.lineNumber} className="border-b border-ink-900/10">
                          <td className="p-1 font-mono" dir="ltr">{row.lineNumber}</td>
                          <td className="p-1 font-mono" dir="ltr">{row.bookingDate}</td>
                          <td className="p-1">{row.description}</td>
                          <td className="p-1 text-left font-mono" dir="ltr">{row.amount.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {parsed.rows.length > 100 && <p className="micro mt-1">عرض أول 100 سطر فقط.</p>}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="عدد الكشوف" value={String(statements.length)} />
        <StatTile label="بانتظار المطابقة" value={String(statements.filter((item) => item.status === "IMPORTED").length)} accent />
        <StatTile label="مُقرّرة" value={String(statements.filter((item) => item.status === "RECONCILED").length)} />
        <StatTile label="مُلغاة" value={String(statements.filter((item) => item.status === "CANCELLED").length)} />
      </div>

      <div className="card space-y-3">
        <h2 className="font-display text-lg font-extrabold">كشوف البنك</h2>
        {statements.length === 0 ? (
          <EmptyState title="لا توجد كشوف مستوردة" hint="ابدأ باستيراد كشف بنك من ملف CSV، ثم طابق سطوره مع السندات." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-ink-900/20 bg-ink-50 text-right text-xs text-ink-500">
                <tr><th className="p-2">الحساب</th><th className="p-2">الفترة</th><th className="p-2">الحالة</th><th className="p-2 text-left">وارد</th><th className="p-2 text-left">صادر</th><th className="p-2 text-left">غير مطابق</th></tr>
              </thead>
              <tbody>
                {statements.map((statement) => (
                  <tr
                    key={statement.id}
                    className={`cursor-pointer border-b border-ink-900/10 last:border-0 ${statement.id === selectedId ? "bg-brass-50/60" : ""}`}
                    onClick={() => setSelectedId(statement.id)}
                  >
                    <td className="p-2 font-bold">{statement.account}</td>
                    <td className="p-2 font-mono text-xs" dir="ltr">{statement.periodFrom} → {statement.periodTo}</td>
                    <td className="p-2"><StatusPill tone={statement.status === "RECONCILED" ? "success" : statement.status === "CANCELLED" ? "danger" : "warning"} label={statusLabel[statement.status]} /></td>
                    <td className="p-2 text-left font-mono" dir="ltr">{statement.totals.inflow.toFixed(2)}</td>
                    <td className="p-2 text-left font-mono" dir="ltr">{statement.totals.outflow.toFixed(2)}</td>
                    <td className="p-2 text-left font-mono" dir="ltr">{statement.totals.unmatched}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {detail && (
        <section className="card space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-900/10 pb-3">
            <div>
              <h2 className="font-display text-lg font-extrabold">تفاصيل الكشف — {detail.account}</h2>
              <p className="micro">{detail.periodFrom} → {detail.periodTo} · {detail.lines.length} سطر · مستورد بواسطة {detail.importedBy}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-soft text-xs" disabled={!editable || busy} onClick={() => void finalize()}>
                إقرار التسوية
              </button>
              <button type="button" className="btn-soft text-xs text-danger-600" disabled={detail.status === "CANCELLED" || busy} onClick={() => void cancelStatement()}>
                إلغاء الكشف
              </button>
            </div>
          </div>

          {detail.status === "RECONCILED" && (
            <div className="sheet-frame bg-ink-50/60 p-3 text-xs">
              <p className="rule-label mb-1">ملاحظات الإقرار</p>
              <p>{detail.notes || "لا توجد ملاحظات."}</p>
            </div>
          )}
          {detail.status === "IMPORTED" && detail.totals.unmatched > 0 && (
            <div className="sheet-frame bg-ink-50/60 p-3 text-xs">
              <label className="label">سبب الفرق قبل الإقرار (مطلوب عند وجود سطور غير مطابقة)</label>
              <textarea className="input min-h-[60px]" value={finalNotes} onChange={(event) => setFinalNotes(event.target.value)} />
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-ink-900/20 bg-ink-50 text-right text-xs text-ink-500">
                <tr><th className="p-2">#</th><th className="p-2">التاريخ</th><th className="p-2">البيان</th><th className="p-2">المرجع</th><th className="p-2 text-left">المبلغ</th><th className="p-2">الحالة</th><th className="p-2">السند</th><th className="p-2">إجراء</th></tr>
              </thead>
              <tbody>
                {detail.lines.map((line) => (
                  <tr key={line.id} className="border-b border-ink-900/10 last:border-0 align-top">
                    <td className="p-2 font-mono" dir="ltr">{line.lineNumber}</td>
                    <td className="p-2 whitespace-nowrap">{formatDateAr(line.bookingDate)}</td>
                    <td className="p-2 max-w-[260px]">{line.description}</td>
                    <td className="p-2 font-mono text-xs" dir="ltr">{line.reference ?? "—"}</td>
                    <td className="p-2 text-left font-mono font-bold" dir="ltr">{formatCurrency(line.amount, line.currency)}</td>
                    <td className="p-2"><StatusPill tone={line.status === "MATCHED" ? "success" : line.status === "IGNORED" ? "danger" : "warning"} label={statusLabel[line.status]} /></td>
                    <td className="p-2 text-xs">
                      {line.matchedVoucher ? (
                        <span dir="ltr">{line.matchedVoucher.number} · {line.matchedVoucher.type === "RECEIPT" ? "قبض" : "صرف"}</span>
                      ) : line.ignoreReason ? (
                        <span className="text-ink-500">{line.ignoreReason}</span>
                      ) : "—"}
                    </td>
                    <td className="p-2">
                      {!editable ? (
                        <span className="micro">—</span>
                      ) : line.status === "MATCHED" ? (
                        <button type="button" className="text-[11px] font-bold text-brass-700 underline" disabled={busy} onClick={() => void applyLineAction("unmatch", line.id, {})}>
                          فك المطابقة
                        </button>
                      ) : line.status === "UNMATCHED" ? (
                        <div className="flex min-w-[190px] flex-col gap-2">
                          <button type="button" className="text-[11px] font-bold text-brass-700 underline" disabled={busy} onClick={() => void loadSuggestions(line.id)}>
                            مقترحات السندات
                          </button>
                          {activeLineId === line.id && (
                            <div className="space-y-2 rounded-sm border border-ink-900/15 bg-paper-50 p-2">
                              {suggestions.length === 0 ? (
                                <p className="micro">لا توجد مقترحات؛ تحقق من المبلغ والتاريخ.</p>
                              ) : (
                                <>
                                  <select className="input text-xs" value={chosenVoucherId} onChange={(event) => setChosenVoucherId(event.target.value)}>
                                    <option value="">اختر سنداً</option>
                                    {suggestions.map((item) => (
                                      <option key={item.voucherId} value={item.voucherId} dir="ltr">
                                        {item.voucherNumber} — {item.partyName} ({item.reasons.join("، ")})
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    className="btn-primary text-[11px]"
                                    disabled={busy || !chosenVoucherId}
                                    onClick={() => void applyLineAction("match", line.id, { voucherId: chosenVoucherId })}
                                  >
                                    تأكيد المطابقة
                                  </button>
                                </>
                              )}
                              <div className="flex gap-1">
                                <input className="input text-xs" placeholder="سبب الاستبعاد" value={ignoreReason} onChange={(event) => setIgnoreReason(event.target.value)} />
                                <button type="button" className="btn-soft text-[11px]" disabled={busy || ignoreReason.trim().length < 5} onClick={() => void applyLineAction("ignore", line.id, { reason: ignoreReason })}>
                                  استبعاد
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (
                        <button type="button" className="text-[11px] font-bold text-brass-700 underline" disabled={busy} onClick={() => void applyLineAction("unmatch", line.id, {})}>
                          إعادة للانتظار
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-ink-900 bg-ink-50 font-bold">
                <tr>
                  <td className="p-2" colSpan={4}>الإجمالي — مطابق {detail.totals.matched} · مستبعد {detail.totals.ignored}</td>
                  <td className="p-2 text-left font-mono" dir="ltr">{formatCurrency(detail.totals.net)}</td>
                  <td className="p-2" colSpan={2}>غير مطابق: {detail.totals.unmatched}</td>
                  <td className="p-2" />
                </tr>
              </tfoot>
            </table>
          </div>

          {selected && selected.status === "IMPORTED" && (
            <p className="micro">الرصيد غير المطابق: {formatCurrency(detail.totals.unmatchedNet)} — لا يُقيَّد تلقائياً ويجب تبريره عند الإقرار.</p>
          )}
        </section>
      )}
    </div>
  );
}
