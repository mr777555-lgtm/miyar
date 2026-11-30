"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { EASE_TARGET, FIT_TARGET, RECOMMEND_TARGET } from "@/lib/feedback";

type Summary = {
  responses: number;
  easeAvg: number | null;
  fitAvg: number | null;
  recommendRate: number | null;
  targets: { easeAvg: number; fitAvg: number; recommendRate: number };
  submitted: boolean;
};

function decimal(value: number | null): string {
  return value === null
    ? "—"
    : new Intl.NumberFormat("ar-SA-u-nu-latn", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

function Question({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (score: number) => void;
}) {
  return (
    <div>
      <p className="rule-label">{label}</p>
      <div className="mt-2 flex flex-wrap gap-2" dir="ltr">
        {[1, 2, 3, 4, 5].map((score) => (
          <button
            key={score}
            type="button"
            onClick={() => onChange(score)}
            aria-pressed={value === score}
            className={`h-9 w-9 border text-sm font-bold tabular-nums ${
              value === score
                ? "border-brass-500 bg-brass-50 text-brass-700"
                : "border-ink-900/15 bg-paper-50 text-ink-600 hover:border-brass-300"
            }`}
          >
            {score}
          </button>
        ))}
      </div>
    </div>
  );
}

/** بطاقة رضا داخلية: سؤالان ونسبة توصية، بلا أسماء في النتائج المعروضة. */
export function FeedbackCard() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [ease, setEase] = useState(0);
  const [fit, setFit] = useState(0);
  const [recommend, setRecommend] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/feedback/summary", { cache: "no-store" });
      if (!res.ok) throw new Error("تعذّر تحميل ملخّص الرضا");
      setSummary(await res.json());
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "خطأ غير متوقع");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ease || !fit) {
      setError("يرجى الإجابة عن السؤالين قبل الإرسال");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ease, fit, recommend }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? "تعذّر إرسال التقييم");
      setDone(true);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "خطأ غير متوقع");
    } finally {
      setBusy(false);
    }
  }

  const submitted = done || summary?.submitted === true;

  return (
    <section className="card">
      <p className="rule-label">قياس الرضا الداخلي / INTERNAL CSAT</p>
      <p className="mt-2 text-xs leading-relaxed text-ink-500">
        سؤالان ونسبة التوصية؛ أهداف داخلية مستمدة من منهجية G2 وليست تقييماً خارجياً أو اعتماداً رسمياً.
      </p>

      {error && <p className="mt-3 border border-danger-300 bg-danger-50 px-3 py-2 text-xs text-danger-700">{error}</p>}

      {summary && (
        <div className="mt-4 grid gap-2 border-y border-ink-900/10 py-4 text-xs sm:grid-cols-4">
          <p>الاستجابات: <span className="font-bold" dir="ltr">{summary.responses}</span></p>
          <p>السهولة: <span className="font-bold" dir="ltr">{decimal(summary.easeAvg)} / {decimal(summary.targets.easeAvg)}</span></p>
          <p>ملاءمة المتطلبات: <span className="font-bold" dir="ltr">{decimal(summary.fitAvg)} / {decimal(summary.targets.fitAvg)}</span></p>
          <p>التوصية: <span className="font-bold" dir="ltr">{decimal(summary.recommendRate)}% / {RECOMMEND_TARGET}%</span></p>
        </div>
      )}

      {submitted ? (
        <p className="mt-4 text-sm font-bold text-success-700">
          شكراً لك؛ سُجّل تقييمك لهذه الدورة. يمكنك التقييم مجدداً بعد 90 يوماً.
        </p>
      ) : (
        <form onSubmit={submit} className="mt-4 space-y-4">
          <Question label="1) كيف تقيّم سهولة استخدام مِعْيار؟ (1 ضعيف – 5 ممتاز)" value={ease} onChange={setEase} />
          <Question label="2) إلى أي مدى يلبي النظام متطلبات عملك؟ (1 ضعيف – 5 ممتاز)" value={fit} onChange={setFit} />
          <label className="flex items-center gap-2 text-sm text-ink-700">
            <input type="checkbox" checked={recommend} onChange={(e) => setRecommend(e.target.checked)} />
            هل توصي بالمنتج لزميل في العمل؟
          </label>
          <button type="submit" className="btn" disabled={busy}>
            {busy ? "جارٍ الإرسال…" : "إرسال التقييم"}
          </button>
          <p className="text-[11px] text-ink-400">
            الأهداف الداخلية: السهولة ≥ {EASE_TARGET}، الملاءمة ≥ {FIT_TARGET}، التوصية ≥ {RECOMMEND_TARGET}%.
          </p>
        </form>
      )}
    </section>
  );
}
