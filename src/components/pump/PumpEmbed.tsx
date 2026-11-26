"use client";

import { useCallback, useEffect, useReducer } from "react";
import {
  INITIAL_PUMP_HEALTH,
  isPumpEmbedVisible,
  reducePumpHealth,
} from "@/lib/pump/health";

/**
 * يغلّف iframe أداة التصميم بفحص جاهزية حقيقي.
 *
 * الفحص الدوري صامت: لا يضع الحالة في "checking" ولا يفكّك الـ iframe، لأن أي
 * إعادة تحميل للإطار أثناء الكتابة تُفرّغ مدخلات Streamlit. حالة "checking"
 * تظهر فقط في التحميل الأول أو عند ضغط "إعادة المحاولة".
 */
export function PumpEmbed({ src }: { src: string }) {
  const [health, dispatch] = useReducer(reducePumpHealth, INITIAL_PUMP_HEALTH);
  const embedVisible = isPumpEmbedVisible(health);

  const check = useCallback(async (explicit = false) => {
    if (explicit) dispatch("CHECK_STARTED");
    try {
      const response = await fetch("/api/pump/health", { cache: "no-store" });
      dispatch(response.ok ? "CHECK_OK" : "CHECK_FAILED");
    } catch {
      dispatch("CHECK_FAILED");
    }
  }, []);

  useEffect(() => {
    void check(true);
    const timer = setInterval(() => void check(false), 20_000);
    return () => clearInterval(timer);
  }, [check]);

  return (
    <div className="card overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-900/10 bg-ink-950 px-5 py-3 text-paper-50">
        <div className="flex items-center gap-3">
          <span className="h-2 w-2 bg-brass-400 shadow-[0_0_8px_#c89937]" />
          <span className="font-mono text-[10px] tracking-widest text-brass-300">ENGINEERING DESK</span>
          <span dir="ltr" className="font-mono text-[10px] text-ink-400">{src}</span>
        </div>
        <span className="micro !text-ink-400">
          {health.status === "ready"
            ? "STREAMLIT / LOCAL SERVICE"
            : health.status === "checking"
              ? "جارٍ فحص الخدمة…"
              : "الخدمة غير متاحة"}
        </span>
      </div>

      {embedVisible && (
        <iframe
          key={src}
          src={src}
          title="أداة مكتب التصميم الهندسي"
          className="h-[calc(100vh-320px)] min-h-[620px] w-full border-0 bg-paper-50"
          loading="eager"
        />
      )}

      {health.status === "checking" && (
        <div className="grid min-h-[620px] place-items-center bg-paper-50 p-8 text-center">
          <p className="text-sm text-ink-500">جارٍ التحقق من جاهزية مكتب التصميم…</p>
        </div>
      )}

      {health.status === "down" && (
        <div className="grid min-h-[620px] place-items-center bg-paper-50 p-8">
          <div className="max-w-xl space-y-4 text-center">
            <div className="mx-auto grid h-14 w-14 place-items-center border-2 border-brass-400 font-display text-2xl text-brass-600">!</div>
            <h2 className="font-display text-lg font-extrabold text-ink-900">مكتب التصميم غير مشغّل حالياً</h2>
            <p className="text-sm leading-relaxed text-ink-500">
              الأداة الهندسية تعمل محلياً على المنفذ 8501 وتُعرض داخل مِعْيار عبر المنفذ 3000.
              شغّلها من الملف <code dir="ltr" className="font-mono text-ink-700">scripts\start-miyaar.cmd</code>
              الذي يشغّل قاعدة البيانات والتطبيق والأداة معاً، ثم أعد المحاولة.
            </p>
            <pre dir="ltr" className="overflow-x-auto border border-ink-900/10 bg-ink-950 px-4 py-3 text-left font-mono text-[11px] text-brass-300">
              {`scripts\\start-miyaar.cmd`}
            </pre>
            <button className="btn-primary" onClick={() => void check(true)}>
              إعادة المحاولة
            </button>
            <p className="micro">لا تفتح المنفذ 8501 في جدار الحماية — الوصول يكون عبر 3000 فقط.</p>
          </div>
        </div>
      )}
    </div>
  );
}
