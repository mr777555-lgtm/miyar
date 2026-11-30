"use client";

import { useCallback, useEffect, useState } from "react";
import { EmptyState, PageHeading, StatTile } from "@/components/ui/Primitives";

type Rule = {
  id: string;
  kind: string;
  value: string;
  reason: string | null;
  enabled: boolean;
  createdAt: string;
};

type Event = {
  id: string;
  type: string;
  severity: string;
  ip: string | null;
  path: string | null;
  method: string | null;
  detail: string | null;
  source: string;
  createdAt: string;
};

type Data = {
  config: {
    enabled: boolean;
    csrf: boolean;
    headers: boolean;
    allowIps: string;
    denyIps: string;
    loginLimit: number;
    apiLimit: number;
  };
  summary: {
    totalEvents: number;
    events24h: number;
    blocked24h: number;
    activeRules: number;
  };
  rules: Rule[];
  events: Event[];
};

const eventLabel: Record<string, string> = {
  RATE_LIMIT: "تجاوز معدل الطلبات",
  IP_BLOCKED: "عنوان محظور",
  CSRF_BLOCK: "مصدر مرفوض",
  LOGIN_FAILED: "فشل تسجيل دخول",
  LOGIN_SUCCESS: "دخول ناجح",
  FORBIDDEN: "محاولة صلاحية مرفوضة",
  UNAUTHORIZED: "طلب بلا جلسة",
  FIREWALL_RULE_ADDED: "قاعدة جديدة",
  FIREWALL_RULE_TOGGLED: "تعديل قاعدة",
  FIREWALL_RULE_REMOVED: "حذف قاعدة",
};

export function SecurityCenter() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [form, setForm] = useState({ kind: "IP_BLOCK", value: "", reason: "" });

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/security", { cache: "no-store" });
      if (!res.ok) throw new Error("تعذّر تحميل بيانات الأمان");
      setData(await res.json());
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "خطأ غير متوقع");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function addRule(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/security/rules", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(form),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "تعذّر إضافة القاعدة");
      setForm({ kind: "IP_BLOCK", value: "", reason: "" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "خطأ غير متوقع");
    } finally {
      setBusy(false);
    }
  }

  async function exportAudit() {
    setExporting(true);
    setError("");
    try {
      const end = new Date();
      const start = new Date(end.getTime() - 90 * 86_400_000);
      const day = (date: Date) => date.toISOString().slice(0, 10);
      const from = day(start);
      const to = day(end);
      const res = await fetch(`/api/audit/export?from=${from}&to=${to}`, { cache: "no-store" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? "تعذّر تصدير سجل التدقيق");
      }
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `miyar-audit-${from}-${to}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "خطأ غير متوقع");
    } finally {
      setExporting(false);
    }
  }

  async function changeRule(id: string, action: "toggle" | "delete", enabled?: boolean) {
    setBusy(true);
    try {
      const res = await fetch(`/api/security/rules/${id}`, {
        method: action === "delete" ? "DELETE" : "PATCH",
        headers: action === "delete" ? undefined : { "content-type": "application/json" },
        body: action === "delete" ? undefined : JSON.stringify({ enabled }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? "تعذّر تعديل القاعدة");
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "خطأ غير متوقع");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeading
        title="مركز الأمان"
        subtitle="جدار حماية التطبيق — العناوين، المعدلات، وسجل الأحداث"
        action={
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-soft" onClick={() => void load()} disabled={busy}>
              تحديث البيانات
            </button>
            <button type="button" className="btn-soft" onClick={() => void exportAudit()} disabled={exporting}>
              {exporting ? "جارٍ التصدير…" : "تصدير سجل التدقيق (90 يوماً)"}
            </button>
          </div>
        }
      />

      {error && <p className="border border-danger-300 bg-danger-50 px-4 py-3 text-sm text-danger-700">{error}</p>}

      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label="أحداث اليوم" value={data.summary.events24h} accent />
            <StatTile label="محاولات محظورة" value={data.summary.blocked24h} />
            <StatTile label="قواعد مفعّلة" value={data.summary.activeRules} />
            <StatTile label="إجمالي السجل" value={data.summary.totalEvents} />
          </div>

          <div className="card p-5">
            <div className="mb-4 flex items-center justify-between border-b border-ink-900/10 pb-3">
              <h2 className="font-display text-lg font-bold text-ink-900">حالة الحماية</h2>
              <span className={data.config.enabled ? "stamp" : "border border-danger-300 px-2 py-1 text-[11px] text-danger-600"}>
                {data.config.enabled ? "الجدار مفعّل" : "الجدار معطّل"}
              </span>
            </div>
            <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <Spec label="CSRF" value={data.config.csrf ? "مفعّل" : "معطّل"} />
              <Spec label="رؤوس الأمان" value={data.config.headers ? "مفعّلة" : "معطّلة"} />
              <Spec label="حد الدخول" value={`${data.config.loginLimit} / 15 دقيقة`} />
              <Spec label="حد API" value={`${data.config.apiLimit} / دقيقة`} />
              <Spec label="قائمة السماح" value={data.config.allowIps || "الكل"} />
              <Spec label="قائمة المنع" value={data.config.denyIps || "لا شيء"} />
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <form onSubmit={addRule} className="card space-y-4 p-5">
              <div>
                <p className="eyebrow">إضافة قاعدة</p>
                <h2 className="mt-1 font-display text-lg font-bold text-ink-900">التحكم في عناوين IP</h2>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="rule-label">الإجراء</span>
                  <select
                    className="input"
                    value={form.kind}
                    onChange={(e) => setForm({ ...form, kind: e.target.value })}
                  >
                    <option value="IP_BLOCK">حظر عنوان</option>
                    <option value="IP_ALLOW">سماح بعنوان</option>
                  </select>
                </label>
                <label className="block">
                  <span className="rule-label">العنوان أو CIDR</span>
                  <input
                    className="input font-mono"
                    dir="ltr"
                    placeholder="192.168.1.20 أو 192.168.1.0/24"
                    value={form.value}
                    onChange={(e) => setForm({ ...form, value: e.target.value })}
                    required
                  />
                </label>
              </div>
              <label className="block">
                <span className="rule-label">السبب (اختياري)</span>
                <input
                  className="input"
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                  placeholder="جهاز غير مخوّل"
                />
              </label>
              <button className="btn-primary" disabled={busy}>إضافة القاعدة</button>
            </form>

            <div className="card overflow-hidden">
              <div className="border-b border-ink-900/10 px-5 py-4">
                <p className="eyebrow">القواعد الحالية</p>
                <h2 className="mt-1 font-display text-lg font-bold text-ink-900">سجل العناوين</h2>
              </div>
              {data.rules.length === 0 ? (
                <div className="p-5">
                  <EmptyState title="لا توجد قواعد" hint="أضف عنوان IP لحظره أو للسماح له صراحةً." />
                </div>
              ) : (
                <div className="divide-y divide-ink-900/10">
                  {data.rules.map((rule) => (
                    <div key={rule.id} className="flex items-center gap-3 px-5 py-3">
                      <span className={`font-mono text-[10px] ${rule.kind === "IP_BLOCK" ? "text-danger-600" : "text-success-600"}`}>
                        {rule.kind === "IP_BLOCK" ? "BLOCK" : "ALLOW"}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-mono text-xs" dir="ltr">{rule.value}</p>
                        <p className="truncate text-[11px] text-ink-400">{rule.reason ?? "—"}</p>
                      </div>
                      <button
                        type="button"
                        className="border border-ink-900/15 px-2 py-1 text-[10px] font-bold text-ink-600 hover:bg-paper-100"
                        onClick={() => void changeRule(rule.id, "toggle", !rule.enabled)}
                        disabled={busy}
                      >
                        {rule.enabled ? "تعطيل" : "تفعيل"}
                      </button>
                      <button
                        type="button"
                        className="border border-danger-200 px-2 py-1 text-[10px] font-bold text-danger-600 hover:bg-danger-50"
                        onClick={() => void changeRule(rule.id, "delete")}
                        disabled={busy}
                      >
                        حذف
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="border-b border-ink-900/10 px-5 py-4">
              <p className="eyebrow">سجل غير قابل للتعديل</p>
              <h2 className="mt-1 font-display text-lg font-bold text-ink-900">آخر الأحداث الأمنية</h2>
            </div>
            {data.events.length === 0 ? (
              <div className="p-5">
                <EmptyState title="السجل فارغ" hint="ستظهر هنا محاولات الدخول والحظر وتغييرات القواعد." />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b border-ink-900/10 text-right text-ink-400">
                    <tr>
                      <th className="p-3 text-xs">الحدث</th>
                      <th className="p-3 text-xs">العنوان</th>
                      <th className="p-3 text-xs">المسار</th>
                      <th className="p-3 text-xs">التفاصيل</th>
                      <th className="p-3 text-xs">الوقت</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink-900/10">
                    {data.events.map((event) => (
                      <tr key={event.id} className="align-top hover:bg-paper-100/60">
                        <td className="p-3">
                          <span className={severityClass(event.severity)}>
                            {eventLabel[event.type] ?? event.type}
                          </span>
                        </td>
                        <td className="p-3 font-mono text-[11px]" dir="ltr">{event.ip ?? "—"}</td>
                        <td className="p-3 font-mono text-[11px]" dir="ltr">{event.path ?? "—"}</td>
                        <td className="max-w-xs p-3 text-xs text-ink-500">{event.detail ?? "—"}</td>
                        <td className="p-3 font-mono text-[10px] text-ink-400" dir="ltr">
                          {new Date(event.createdAt).toLocaleString("en-GB")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function Spec({ label, value }: { label: string; value: string }) {
  return (
    <div className="border border-ink-900/10 bg-paper-50 px-3 py-2">
      <p className="eyebrow">{label}</p>
      <p className="mt-1 truncate font-mono text-xs text-ink-800" dir="ltr">{value}</p>
    </div>
  );
}

function severityClass(severity: string) {
  if (severity === "critical") return "font-bold text-danger-600";
  if (severity === "warning") return "font-bold text-warning-600";
  return "font-bold text-ink-700";
}
