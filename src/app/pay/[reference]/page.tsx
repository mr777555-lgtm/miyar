"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

type OrderView = {
  reference: string;
  status: string;
  amountCents: number;
  currency: string;
  gateway: string;
  tenant: { nameAr: string | null; name: string; vatNumber: string };
};

type Credential = { role: string; name: string; email: string; password: string };

export default function MockCheckoutPage() {
  const params = useParams<{ reference: string }>();
  const reference = params.reference;
  const [order, setOrder] = useState<OrderView | null>(null);
  const [error, setError] = useState("");
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch(`/api/payments/order?reference=${encodeURIComponent(reference)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "تعذّر تحميل طلب الدفع");
        setOrder(data.order as OrderView);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "تعذّر تحميل طلب الدفع"));
  }, [reference]);

  async function confirm() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/payments/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reference }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "تعذّر تأكيد الدفع");
      setCredentials(data.credentials ?? []);
      setOrder((current) => (current ? { ...current, status: "PAID" } : current));
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر تأكيد الدفع");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl p-6">
      <div className="card space-y-4">
        <div>
          <p className="eyebrow">SYS / MI'YAR · LOCAL CHECKOUT</p>
          <h1 className="mt-2 font-display text-2xl font-extrabold">تفعيل اشتراك الشركة</h1>
        </div>

        <div className="rounded border border-warning-300 bg-warning-50 p-3 text-xs leading-relaxed text-warning-900">
          هذه صفحة محاكاة محلية: لا تُحوَّل أي أموال، ولا يُتصل بأي بوابة أو جهة خارجية.
          التأكيد هنا ينشئ حسابات الشركة ويفعّلها داخل قاعدة البيانات المحلية فقط.
        </div>

        {error && <p className="rounded border border-danger-300 bg-danger-50 p-3 text-sm text-danger-700">{error}</p>}

        {order && (
          <>
            <dl className="grid gap-2 text-xs sm:grid-cols-2">
              <div className="border border-slate-200 p-3">
                <dt className="text-slate-500">الشركة</dt>
                <dd className="mt-1 font-bold">{order.tenant.nameAr ?? order.tenant.name}</dd>
              </div>
              <div className="border border-slate-200 p-3">
                <dt className="text-slate-500">الرقم الضريبي</dt>
                <dd className="mt-1 font-mono" dir="ltr">{order.tenant.vatNumber}</dd>
              </div>
              <div className="border border-slate-200 p-3">
                <dt className="text-slate-500">رقم الطلب</dt>
                <dd className="mt-1 font-mono" dir="ltr">{order.reference}</dd>
              </div>
              <div className="border border-slate-200 p-3">
                <dt className="text-slate-500">المبلغ (رمزي)</dt>
                <dd className="mt-1 font-mono" dir="ltr">{(order.amountCents / 100).toFixed(2)} {order.currency}</dd>
              </div>
            </dl>
            {order.status === "PENDING" ? (
              <button type="button" className="btn-primary" onClick={() => void confirm()} disabled={busy}>
                {busy ? "جارٍ التفعيل…" : "تأكيد الدفع التجريبي وتفعيل الشركة"}
              </button>
            ) : (
              <p className="rounded border border-link-300 bg-link-50 p-3 text-sm text-link-800">
                تم تفعيل الشركة ✅
              </p>
            )}
          </>
        )}

        {credentials.length > 0 && (
          <div className="space-y-2">
            <h2 className="font-semibold">حسابات الشركة — احفظها الآن</h2>
            {credentials.map((credential) => (
              <div key={credential.email} className="border border-slate-200 p-3 font-mono text-[11px]" dir="ltr">
                {credential.role} · {credential.email} · {credential.password}
              </div>
            ))}
          </div>
        )}

        <Link className="btn-soft inline-block" href="/subscription">العودة إلى الاشتراك</Link>
      </div>
    </div>
  );
}
