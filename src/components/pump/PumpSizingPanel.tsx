"use client";

import { PageHeading } from "@/components/ui/Primitives";

const DEFAULT_URL = "http://localhost:8501";

export function PumpSizingPanel() {
  const url = process.env.NEXT_PUBLIC_PUMP_SIZING_URL ?? DEFAULT_URL;

  return (
    <div className="space-y-6">
      <PageHeading
        title="تحديد الغطاسات والكيبلات"
        subtitle="حساب الرفع الديناميكي واختيار المضخة ومقاس الكيبل — أداة هندسية مساعدة"
        action={
          <a href={url} target="_blank" rel="noopener noreferrer" className="btn-soft">
            فتح الأداة في تبويب جديد ↗
          </a>
        }
      />

      <div className="card overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-900/10 bg-ink-950 px-5 py-3 text-paper-50">
          <div className="flex items-center gap-3">
            <span className="h-2 w-2 bg-brass-400 shadow-[0_0_8px_#c89937]" />
            <span className="font-mono text-[10px] tracking-widest text-brass-300">WELL PUMP DESK</span>
            <span className="font-mono text-[10px] text-ink-400">{url}</span>
          </div>
          <span className="micro !text-ink-400">STREAMLIT / LOCAL SERVICE</span>
        </div>

        <iframe
          src={url}
          title="أداة تحديد الغطاسات"
          className="h-[calc(100vh-260px)] min-h-[620px] w-full border-0 bg-paper-50"
          loading="eager"
        />
      </div>

      <div className="border border-ink-900/10 bg-paper-50 p-4 text-xs leading-relaxed text-ink-500">
        <p className="eyebrow mb-2">تشغيل الخدمة</p>
        إذا لم تظهر الأداة أعلاه، شغّلها من مجلد <code dir="ltr" className="font-mono text-ink-700">pump-sizing</code>:
        <pre dir="ltr" className="mt-2 overflow-x-auto border border-ink-900/10 bg-ink-950 px-3 py-2 font-mono text-[11px] text-brass-300">
{`pip install -r requirements.txt
streamlit run app.py`}
        </pre>
        <p className="mt-2">
          تعمل الأداة محلياً على المنفذ 8501؛ البيانات لا تُرسل إلى أي خدمة خارجية.
        </p>
      </div>
    </div>
  );
}
