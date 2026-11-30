"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDateAr } from "@/lib/utils";

type Tenant = { id: string; nameAr: string | null; name: string; vatNumber: string; status: string };
type Subscription = {
  id: string;
  status: string;
  plan: string;
  amountCents: number;
  currency: string;
  gateway: string;
  startsAt: string | null;
  expiresAt: string | null;
  usable: boolean;
};
type Order = {
  reference: string;
  status: string;
  amountCents: number;
  currency: string;
  gateway: string;
  createdAt: string;
  paidAt: string | null;
};
type Credential = { role: string; name: string; email: string; password: string };

type Data = {
  tenant: Tenant;
  subscription: Subscription | null;
  orders: Order[];
  credentials: Credential[];
  gateway: { id: string; label: string; external: boolean };
  warnings: string[];
};

const statusLabel: Record<string, string> = {
  NONE: "غير مسجّل",
  PENDING: "بانتظار الدفع",
  ACTIVE: "مفعّل",
  EXPIRED: "منتهي",
  CANCELLED: "ملغي",
};

export default function SubscriptionPage() {
  const [tenantId, setTenantId] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (id: string) => {
    const res = await fetch(`/api/subscriptions${id ? `?tenantId=${encodeURIComponent(id)}` : ""}`);
    const payload = await res.json();
    if (!res.ok) {
      setError(payload.error ?? "تعذّر تحميل حالة الاشتراك");
      return;
    }
    setData(payload as Data);
  }, []);

  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("tenantId") ?? "";
    setTenantId(requested);
    void load(requested);
  }, [load]);

  async function startCheckout() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/subscriptions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(tenantId ? { tenantId } : {}),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error ?? "تعذّر بدء الدفع");
      await load(tenantId);
      setMessage(`طلب الدفع ${payload.order.reference} جاهز — انتقل لصفحة الدفع المحلية.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر بدء الدفع");
    } finally {
      setBusy(false);
    }
  }

  const pending = data?.orders.find((order) => order.status === "PENDING");
  const sub = data?.subscription;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">الاشتراك والتفعيل</h1>
        <p className="mt-1 text-sm text-slate-500">
          الشركة لا تعمل داخل البرنامج حتى يُفعَّل اشتراكها. التفعيل ومنح الصلاحيات بيد مدير المنصة فقط.
        </p>
      </div>

      {message && <p className="rounded border border-link-300 bg-link-50 p-3 text-sm text-link-800">{message}</p>}
      {error && <p className="rounded border border-danger-300 bg-danger-50 p-3 text-sm text-danger-700">{error}</p>}

      {data && (
        <>
          <section className="card">
            <h2 className="font-semibold">{data.tenant.nameAr ?? data.tenant.name}</h2>
            <p className="mt-1 font-mono text-[11px] text-slate-500" dir="ltr">{data.tenant.vatNumber}</p>
            <dl className="mt-4 grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div className="border border-slate-200 p-3">
                <dt className="text-slate-500">الحالة</dt>
                <dd className="mt-1 font-bold">{statusLabel[sub?.status ?? "NONE"] ?? sub?.status}</dd>
              </div>
              <div className="border border-slate-200 p-3">
                <dt className="text-slate-500">الخطة</dt>
                <dd className="mt-1 font-mono font-bold" dir="ltr">{sub?.plan ?? "—"}</dd>
              </div>
              <div className="border border-slate-200 p-3">
                <dt className="text-slate-500">القيمة</dt>
                <dd className="mt-1 font-mono font-bold" dir="ltr">
                  {((sub?.amountCents ?? 0) / 100).toFixed(2)} {sub?.currency ?? "SAR"}
                </dd>
              </div>
              <div className="border border-slate-200 p-3">
                <dt className="text-slate-500">ينتهي في</dt>
                <dd className="mt-1 font-mono font-bold" dir="ltr">
                  {sub?.expiresAt ? formatDateAr(sub.expiresAt) : "—"}
                </dd>
              </div>
            </dl>
            <p className="mt-3 text-xs text-slate-500">بوابة الدفع: {data.gateway.label}</p>
          </section>

          {!sub?.usable && (
            <section className="card space-y-3">
              <h2 className="font-semibold">تفعيل الشركة</h2>
              <p className="text-xs leading-relaxed text-slate-600">
                سيُنشأ طلب دفع محلي، وبعد تأكيده تُنشأ تلقائياً حسابات: مدير الشركة، المحاسب، وأمين الصندوق.
              </p>
              <button type="button" className="btn-primary" onClick={() => void startCheckout()} disabled={busy}>
                {busy ? "جارٍ الإنشاء…" : "إنشاء طلب الدفع"}
              </button>
              {pending && (
                <a className="btn-soft inline-block" href={`/pay/${encodeURIComponent(pending.reference)}`}>
                  الانتقال إلى صفحة الدفع المحلية
                </a>
              )}
            </section>
          )}

          {data.credentials.length > 0 && (
            <section className="card space-y-3">
              <h2 className="font-semibold">حسابات الشركة</h2>
              <p className="rounded border border-warning-300 bg-warning-50 p-3 text-xs text-warning-900">
                احفظ هذه البيانات الآن في مكان آمن. من يملكها يستطيع الدخول بصلاحيات الدور الموضح،
                ويمكنك تغييرها أو إيقافها من شاشة الصلاحيات.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-300 text-right">
                      <th className="p-2">الدور</th><th className="p-2">البريد</th><th className="p-2">كلمة المرور</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.credentials.map((credential) => (
                      <tr key={credential.email} className="border-b border-slate-100">
                        <td className="p-2 font-bold">{credential.name}</td>
                        <td className="p-2 font-mono" dir="ltr">{credential.email}</td>
                        <td className="p-2 font-mono" dir="ltr">{credential.password}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section className="card space-y-2">
            <h2 className="font-semibold">سجل الطلبات</h2>
            {data.orders.length === 0 && <p className="text-xs text-slate-500">لا توجد طلبات دفع بعد.</p>}
            {data.orders.map((order) => (
              <div key={order.reference} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 py-2 font-mono text-[11px]">
                <span dir="ltr">{order.reference}</span>
                <span>{order.status}</span>
                <span dir="ltr">{(order.amountCents / 100).toFixed(2)} {order.currency}</span>
              </div>
            ))}
          </section>

          <ul className="list-inside list-disc space-y-1 rounded border border-warning-300 bg-warning-50 p-3 text-xs text-warning-900">
            {data.warnings.map((warning) => <li key={warning}>{warning}</li>)}
          </ul>
        </>
      )}
    </div>
  );
}
