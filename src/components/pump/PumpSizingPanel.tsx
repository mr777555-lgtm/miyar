"use client";

import Link from "next/link";
import { PageHeading } from "@/components/ui/Primitives";
import { cn } from "@/lib/utils";

const DEFAULT_URL = "/pump/";

/** يجب أن يطابق ترتيب SECTIONS وأكوادها في pump-sizing/app.py */
const SECTIONS = [
  { kind: "submersible", label: "💧 غاطس الآبار" },
  { kind: "booster", label: "🏢 بوستر المباني" },
  { kind: "fire", label: "🔥 مكافحة الحريق" },
  { kind: "pipe", label: "🧵 الماسورة" },
  { kind: "electrical", label: "🔌 الكيبل والحماية" },
  { kind: "generator", label: "🔋 المولد" },
  { kind: "solar", label: "☀️ الطاقة الشمسية" },
  { kind: "tank", label: "🛢️ الخزان" },
  { kind: "desalination", label: "🌊 محطات التحلية" },
  { kind: "starting", label: "▶️ طرق التشغيل" },
  { kind: "panel", label: "⚡ تصميم اللوحات" },
  { kind: "sld", label: "🗺️ مخطط أحادي الخط" },
  { kind: "refs", label: "📚 المعايير والمراجع" },
] as const;

type SectionKind = (typeof SECTIONS)[number]["kind"];

export function PumpSizingPanel({ section }: { section?: string }) {
  const url = process.env.NEXT_PUBLIC_PUMP_SIZING_URL ?? DEFAULT_URL;
  const validKinds = new Set<string>(SECTIONS.map((item) => item.kind));
  const activeKind: SectionKind =
    section && validKinds.has(section) ? (section as SectionKind) : "submersible";
  const iframeSrc = `${url}${url.includes("?") ? "&" : "?"}section=${activeKind}`;

  return (
    <div className="space-y-6">
      <PageHeading
        title="مكتب التصميم"
        subtitle="قائمة التصميم داخل لوحة التحكم — اختر القسم فتظهر الأداة الهندسية هذا القسم مباشرة"
        action={
          <a href={iframeSrc} target="_blank" rel="noopener noreferrer" className="btn-soft">
            فتح الأداة في تبويب جديد ↗
          </a>
        }
      />

      <nav aria-label="قائمة مكتب التصميم" className="card p-4 sm:p-5">
        <p className="eyebrow mb-3">قائمة التصميم / DESIGN MENU</p>
        <div className="flex flex-wrap gap-2">
          {SECTIONS.map((item) => {
            const active = item.kind === activeKind;
            return (
              <Link
                key={item.kind}
                href={`/pump-sizing?section=${item.kind}`}
                scroll={false}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "border px-3 py-2 text-xs font-semibold transition-colors",
                  active
                    ? "border-brass-400 bg-ink-950 text-paper-50"
                    : "border-ink-900/10 bg-paper-50 text-ink-700 hover:border-brass-400 hover:bg-paper-100",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      </nav>

      <div className="card overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-900/10 bg-ink-950 px-5 py-3 text-paper-50">
          <div className="flex items-center gap-3">
            <span className="h-2 w-2 bg-brass-400 shadow-[0_0_8px_#c89937]" />
            <span className="font-mono text-[10px] tracking-widest text-brass-300">ENGINEERING DESK</span>
            <span className="font-mono text-[10px] text-ink-400">{iframeSrc}</span>
          </div>
          <span className="micro !text-ink-400">STREAMLIT / LOCAL SERVICE</span>
        </div>

        <iframe
          src={iframeSrc}
          title="أداة مكتب التصميم الهندسي"
          className="h-[calc(100vh-320px)] min-h-[620px] w-full border-0 bg-paper-50"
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
