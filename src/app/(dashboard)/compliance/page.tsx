"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { CheckStatus, ReadinessCheck } from "@/lib/zatca/preflight";

type Summary = {
  environment: string;
  icv: number;
  invoiceCount: number;
  signedCount: number;
  submittedCount: number;
  clearedCount: number;
  lastHash: string;
  chainValid: boolean;
};

const statusStyle: Record<CheckStatus, string> = {
  pass: "bg-success-50 text-success-700 border-success-200",
  warn: "bg-warning-50 text-warning-700 border-warning-200",
  fail: "bg-red-50 text-red-700 border-red-200",
};

const statusLabel: Record<CheckStatus, string> = {
  pass: "سليم",
  warn: "تنبيه",
  fail: "يحتاج إصلاح",
};

export default function CompliancePage() {
  const [checks, setChecks] = useState<ReadinessCheck[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/compliance")
      .then(async (r) => {
        if (!r.ok) throw new Error("تعذّر تحليل حالة الامتثال");
        return r.json();
      })
      .then((d) => { setChecks(d.checks); setSummary(d.summary); })
      .catch((e) => setError(e.message));
  }, []);

  const failed = checks.filter((c) => c.status === "fail").length;
  const warned = checks.filter((c) => c.status === "warn").length;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">مركز الامتثال</h1>
          <p className="mt-1 text-sm text-slate-500">فحص جاهزية ZATCA وسلامة سلسلة التجزئة قبل الإصدار</p>
        </div>
        <Link href="/pos" className="btn-primary">افتح نقاط البيع</Link>
      </div>

      {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {summary && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card label="البيئة" value={summary.environment === "sandbox" ? "تجريبية (Sandbox)" : "إنتاج"} />
            <Card label="عداد ICV" value={String(summary.icv)} />
            <Card label="الفواتير" value={String(summary.invoiceCount)} />
            <Card
              label="سلسلة التجزئة"
              value={summary.chainValid ? "سليمة" : "مقطوعة"}
              tone={summary.chainValid ? "good" : "bad"}
            />
          </div>

          <div className="card">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">نتيجة الفحص</h2>
              <div className="flex gap-2 text-xs">
                {failed > 0 && <span className="rounded-full bg-red-50 px-2 py-1 text-red-700">{failed} مشكلة</span>}
                {warned > 0 && <span className="rounded-full bg-warning-50 px-2 py-1 text-warning-700">{warned} تنبيه</span>}
                {failed === 0 && warned === 0 && <span className="rounded-full bg-success-50 px-2 py-1 text-success-700">الاختبارات المحلية نجحت — جاهزية للاختبار فقط</span>}
              </div>
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {checks.map((check) => (
                <div key={check.id} className={`rounded-xl border p-3 ${statusStyle[check.status]}`}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold">{check.label}</p>
                    <span className="rounded-md bg-white/70 px-2 py-0.5 text-[10px] font-bold">{statusLabel[check.status]}</span>
                  </div>
                  <p className="mt-1 text-xs opacity-80" dir="auto">{check.detail}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="card">
            <h2 className="font-semibold">آخر تجزئة في السلسلة (PIH)</h2>
            <p className="mt-2 break-all rounded-lg bg-slate-50 p-3 font-mono text-[11px] text-slate-500" dir="ltr">
              {summary.lastHash}
            </p>
            <div className="mt-3 grid gap-2 text-xs text-slate-500 sm:grid-cols-3">
              <p>موقّعة: <span className="font-bold text-slate-700">{summary.signedCount}</span></p>
              <p>مُرسلة: <span className="font-bold text-slate-700">{summary.submittedCount}</span></p>
              <p>مُخلّصة: <span className="font-bold text-slate-700">{summary.clearedCount}</span></p>
            </div>
          </div>
        </>
      )}

      <div className="rounded-2xl border border-link-200 bg-link-50 p-4 text-sm text-link-800">
        <p className="font-semibold">وضع انقطاع الإنترنت</p>
        <p className="mt-1 text-xs leading-relaxed">
          تستطيع إصدار فواتير مبسطة (B2C) بدون اتصال؛ تُحفظ محليًا وتُرسل تلقائيًا خلال 24 ساعة من عودة الشبكة،
          وفق قواعد المرحلة الثانية. الفواتير القياسية (B2B) تحتاج تخليصًا فوريًا ولا تُؤجَّل.
        </p>
      </div>
    </div>
  );
}

function Card({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  return (
    <div className="card">
      <p className="text-sm text-slate-500">{label}</p>
      <p className={`mt-2 text-xl font-bold ${tone === "bad" ? "text-red-600" : tone === "good" ? "text-success-600" : "text-link-700"}`}>
        {value}
      </p>
    </div>
  );
}
