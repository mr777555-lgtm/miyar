import { cn } from "@/lib/utils";
import { toneClass, type StatusTone } from "@/lib/document-view";

export function PageHeading({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="page-heading flex flex-wrap items-end justify-between gap-4">
      <div>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="h-2 w-2 bg-brass-400" />
          <span className="eyebrow">مِعْيار / المبيعات</span>
          <span className="micro">— DOC SYS</span>
        </div>
        <h1 className="font-display text-[26px] font-extrabold tracking-tight text-ink-900">{title}</h1>
        <p className="mt-1 text-sm text-ink-500">{subtitle}</p>
      </div>
      {action}
    </div>
  );
}

export function StatusPill({ label, tone = "neutral" }: { label: string; tone?: StatusTone }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm px-2.5 py-1 text-[11px] font-bold ring-1 ring-inset", toneClass[tone])}>
      <span className="h-1.5 w-1.5 shrink-0 bg-current opacity-70" />
      {label}
    </span>
  );
}

export function StatTile({ label, value, accent = false }: { label: string; value: string | number; accent?: boolean }) {
  return (
    <div className={cn("relative overflow-hidden border p-4", accent ? "border-ink-900 bg-ink-950 text-paper-50" : "border-ink-900/10 bg-paper-50")}>
      <span className="absolute inset-x-0 top-0 h-[2px] bg-brass-400" />
      <p className={cn("eyebrow", accent && "!text-brass-300")}>{label}</p>
      <p className={cn("mt-2 font-display text-2xl font-extrabold tabular-nums", accent ? "text-paper-50" : "text-ink-900")}>{value}</p>
    </div>
  );
}

export function EmptyState({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 border border-dashed border-ink-900/15 bg-paper-50/60 px-4 py-14 text-center">
      <div className="grid h-12 w-12 place-items-center border border-brass-300 bg-brass-50 font-display text-xl text-brass-600">▤</div>
      <p className="font-display font-bold text-ink-800">{title}</p>
      <p className="max-w-md text-sm text-ink-400">{hint}</p>
    </div>
  );
}
