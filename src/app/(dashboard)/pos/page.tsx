"use client";

import Link from "next/link";
import QRCode from "qrcode";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  enqueueSale,
  InvoicePostError,
  listQueue,
  newQueuedSale,
  postInvoice,
  remainingLabel,
  retryFailedSales,
  syncOfflineQueue,
  QUEUE_CHANGED_EVENT,
  QUEUE_SYNC_STARTED_EVENT,
  QUEUE_SYNCED_EVENT,
  type InvoicePayload,
  type InvoiceResult,
  type QueuedSale,
  type QueueSyncResult,
} from "@/lib/pos/offline-queue";
import { formatCurrency } from "@/lib/utils";

type Product = {
  id: string;
  name: string;
  nameAr: string | null;
  salePrice: string;
  barcode: string | null;
};

type CartItem = { product: Product; quantity: number };
export default function POSPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [query, setQuery] = useState("");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [paymentMethod, setPaymentMethod] = useState("CASH");
  const [result, setResult] = useState<InvoiceResult | null>(null);
  const [qrImage, setQrImage] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [online, setOnline] = useState(true);
  const [queue, setQueue] = useState<QueuedSale[]>([]);
  const [flushing, setFlushing] = useState(false);
  const [readiness, setReadiness] = useState<{ fail: number; warn: number } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  function refreshQueue() { listQueue().then(setQueue).catch(() => {}); }

  useEffect(() => {
    setOnline(navigator.onLine);
    refreshQueue();
    fetch("/api/compliance")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setReadiness({
        fail: d.checks.filter((c: { status: string }) => c.status === "fail").length,
        warn: d.checks.filter((c: { status: string }) => c.status === "warn").length,
      }))
      .catch(() => {});
    // فتح جلسة اليوم بطريقة idempotent؛ لا تعطّل البيع إن فشل أو لم تكن الصلاحية ممنوحة.
    fetch("/api/pos/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    }).catch(() => {});

    // المزامنة نفسها تتم في وحدة مشتركة تخدم صفحة POS والعامل الخدمي معاً.
    function onSyncStarted() { setFlushing(true); }
    function onQueueChanged() { refreshQueue(); }
    function onSynced(e: Event) {
      setFlushing(false);
      refreshQueue();
      const detail = (e as CustomEvent<QueueSyncResult>).detail;
      if (detail?.synced > 0) {
        setNotice(`تمت مزامنة ${detail.synced} فاتورة بنجاح ✅`);
        if (detail.last) void showResult(detail.last);
      }
    }
    window.addEventListener(QUEUE_SYNC_STARTED_EVENT, onSyncStarted);
    window.addEventListener(QUEUE_CHANGED_EVENT, onQueueChanged);
    window.addEventListener(QUEUE_SYNCED_EVENT, onSynced);

    function onOnline() { setOnline(true); }
    function onOffline() { setOnline(false); }
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    function onKey(e: KeyboardEvent) {
      if (e.key === "/" && document.activeElement?.tagName !== "INPUT") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKey);

    return () => {
      window.removeEventListener(QUEUE_SYNC_STARTED_EVENT, onSyncStarted);
      window.removeEventListener(QUEUE_CHANGED_EVENT, onQueueChanged);
      window.removeEventListener(QUEUE_SYNCED_EVENT, onSynced);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  // البحث عن الباركود يذهب للخادم: القائمة محدودة بـ200 صنف، فلا يُفقد صنف خارج الصفحة الأولى.
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const q = query.trim();
      const url = `/api/products?limit=200${q ? `&q=${encodeURIComponent(q)}` : ""}`;
      fetch(url, { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (d) setProducts(d.products ?? []); })
        .catch((e) => { if (e?.name !== "AbortError") setError("تعذّر تحميل المنتجات"); });
    }, 150);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) =>
      [p.nameAr, p.name, p.barcode].some((v) => v?.toLowerCase().includes(q))
    );
  }, [products, query]);

  // أسعار المنتجات شاملة الضريبة، لذا نستخرج الضريبة بنفس منطق محرك ZATCA
  const vatRate = 0.15;
  const totals = cart.reduce((acc, item) => {
    const gross = Math.round(Number(item.product.salePrice) * item.quantity * 100) / 100;
    const net = Math.round((gross / (1 + vatRate)) * 100) / 100;
    acc.total += gross;
    acc.vat += Math.round((gross - net) * 100) / 100;
    return acc;
  }, { total: 0, vat: 0 });
  const total = Math.round(totals.total * 100) / 100;
  const vat = Math.round(totals.vat * 100) / 100;

  async function showResult(data: InvoiceResult) {
    setResult(data);
    setQrImage(await QRCode.toDataURL(data.qrBase64, { width: 220, margin: 1 }));
  }

  function add(product: Product) {
    setCart((prev) => {
      const found = prev.find((i) => i.product.id === product.id);
      return found
        ? prev.map((i) => i.product.id === product.id ? { ...i, quantity: i.quantity + 1 } : i)
        : [...prev, { product, quantity: 1 }];
    });
  }

  function onSearchKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter" || !query.trim()) return;
    const q = query.trim().toLowerCase();
    const exact = products.find((p) => p.barcode?.toLowerCase() === q);
    const chosen = exact ?? filtered[0];
    if (chosen) {
      add(chosen);
      setQuery("");
    }
  }

  async function checkout() {
    if (cart.length === 0) return;
    setLoading(true);
    setError("");
    setNotice("");

    const payload: InvoicePayload = {
      type: "SIMPLIFIED",
      paymentMethod,
      pricesIncludeVat: true,
      lines: cart.map((i) => ({
        productId: i.product.id,
        name: i.product.nameAr ?? i.product.name,
        code: i.product.barcode,
        quantity: i.quantity,
        unitPrice: Number(i.product.salePrice),
        taxRate: 0.15,
      })),
    };
    const key = `sale-${crypto.randomUUID()}`;

    try {
      if (!online) throw new Error("OFFLINE");
      const data = await postInvoice(payload, key);
      await showResult(data);
      setCart([]);
    } catch (e) {
      if (e instanceof InvoicePostError) {
        // رفض الخادم (4xx/5xx): لا يُخزَّن كبيع غير متصل، ولا تُفرَّغ السلة
        setError(`لم تُصدر الفاتورة (${e.httpStatus ?? "?"}): ${e.message}. راجع البيانات ثم أعد المحاولة.`);
        return;
      }
      try {
        await enqueueSale(newQueuedSale(key, payload, `${cart.length} أصناف · ${formatCurrency(total)}`, total));
        refreshQueue();
        setNotice("انقطع الاتصال — حُفظت العملية في الطابور وستُرسل تلقائيًا عند عودة الشبكة");
        setCart([]);
      } catch {
        setError("تعذّر حفظ العملية محليًا؛ تأكد من مساحة التخزين ثم أعد المحاولة");
      }
    } finally {
      setLoading(false);
    }
  }

  function syncNow() { void syncOfflineQueue(); }

  async function retryFailed() {
    setQueue(await retryFailedSales());
    void syncOfflineQueue();
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">شاشة نقاط البيع</h1>
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/pos/close" className="btn-soft !py-1.5 !text-[11px]">ختام الجلسة</Link>
            <div className={`rounded-full px-3 py-1 text-xs font-bold ${online ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
              {online ? "● متصل" : "● بدون اتصال — وضع الطابور"}
            </div>
          </div>
        </div>

        {readiness && (readiness.fail > 0 || readiness.warn > 0) && (
          <Link href="/compliance" className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">
            <span>
              فحص الامتثال: {readiness.fail} مشكلة، {readiness.warn} تنبيه — راجعها قبل الإصدار
            </span>
            <span className="font-bold">عرض التفاصيل ←</span>
          </Link>
        )}
        {notice && <p className="rounded-xl border border-brand-200 bg-brand-50 p-3 text-sm text-brand-800">{notice}</p>}
        {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        <div className="relative">
          <input
            ref={searchRef}
            className="input pl-24"
            placeholder="ابحث بالاسم أو امسح الباركود ثم Enter  ( / )"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onSearchKey}
          />
          <span className="absolute left-3 top-2.5 rounded-md bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-400">BARCODE</span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((p) => (
            <button key={p.id} onClick={() => add(p)} className="card text-right transition hover:border-brand-400">
              <p className="font-semibold">{p.nameAr ?? p.name}</p>
              <p className="mt-1 text-sm text-brand-700">{formatCurrency(Number(p.salePrice))}</p>
              {p.barcode && <p className="mt-1 font-mono text-[10px] text-slate-400" dir="ltr">{p.barcode}</p>}
            </button>
          ))}
          {filtered.length === 0 && <p className="text-sm text-slate-400">لا توجد نتائج مطابقة</p>}
        </div>
      </section>

      <aside className="card h-fit space-y-4">
        <h2 className="font-semibold">الفاتورة الحالية</h2>
        {cart.length === 0 && <p className="text-sm text-slate-400">اختر منتجًا للبدء</p>}
        {cart.map((i) => (
          <div key={i.product.id} className="flex items-center justify-between border-b pb-2 text-sm">
            <span>{i.product.nameAr ?? i.product.name} × {i.quantity}</span>
            <button
              className="text-red-500"
              onClick={() => setCart((prev) => prev.filter((x) => x.product.id !== i.product.id))}
            >
              حذف
            </button>
          </div>
        ))}

        <div className="flex gap-2 text-sm">
          {(["CASH", "CARD"] as const).map((m) => (
            <button
              key={m}
              onClick={() => setPaymentMethod(m)}
              className={`rounded-lg border px-3 py-1.5 ${paymentMethod === m ? "border-brand-500 bg-brand-50 text-brand-700" : ""}`}
            >
              {m === "CASH" ? "نقدي" : "بطاقة"}
            </button>
          ))}
        </div>

        <div className="space-y-1 border-t pt-3 text-sm">
          <div className="flex justify-between"><span>الضريبة (15%)</span><span>{formatCurrency(vat)}</span></div>
          <div className="flex justify-between font-bold"><span>الإجمالي</span><span>{formatCurrency(total)}</span></div>
        </div>

        <button className="btn-primary w-full" onClick={checkout} disabled={loading || cart.length === 0}>
          {loading ? "جارٍ الإصدار..." : online ? "إصدار فاتورة ZATCA" : "أضف إلى طابور الانتظار"}
        </button>
        <p className="text-[10px] leading-relaxed text-slate-500">
          مبسّط B2C فقط؛ فواتير B2B تتطلب تخليصاً فورياً وتُصدر من مسار منفصل.
        </p>

        {queue.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold">طابور الانتظار ({queue.length})</span>
              <div className="flex gap-1">
                <button onClick={syncNow} disabled={flushing || !online} className="rounded-md bg-amber-600 px-2 py-1 text-white disabled:opacity-40">
                  {flushing ? "جارٍ..." : "مزامنة الآن"}
                </button>
                {queue.some((s) => s.status === "failed") && (
                  <button onClick={retryFailed} disabled={!online} className="rounded-md border border-amber-600 px-2 py-1 disabled:opacity-40">
                    إعادة المحاولة
                  </button>
                )}
              </div>
            </div>
            <div className="mt-2 space-y-1">
              {queue.slice(0, 5).map((s) => (
                <div key={s.key} className="border-t border-amber-200 pt-1">
                  <div className="flex justify-between">
                    <span dir="ltr">{s.createdAt.slice(11, 19)}</span>
                    <span>{s.label}</span>
                  </div>
                  <div className="flex justify-between gap-2 text-[10px] text-amber-700">
                    <span>
                      {s.status === "failed" ? "مرفوض — يراجعه المحاسب" : s.status === "syncing" ? "جارٍ الإرسال" : "بانتظار المزامنة"}
                      {" · "}{remainingLabel(s.dueAt)}
                      {s.attempts > 0 && ` · محاولة ${s.attempts}`}
                    </span>
                    {s.lastError && <span className="truncate" title={s.lastError}>{s.lastError.slice(0, 20)}…</span>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {result && (
          <div className="rounded-xl border border-brand-200 bg-brand-50 p-4 text-center">
            <p className="text-sm font-semibold text-brand-800">{result.invoiceNumber}</p>
            <p className="mt-1 text-[10px] text-brand-700">أُصدر — بانتظار الإرسال إلى FATOORA (ليس «مُخلَّصاً» بعد)</p>
            {qrImage && <img src={qrImage} alt="QR" className="mx-auto my-3" />}
            <p className="break-all text-[10px] text-slate-500">{result.invoiceHash}</p>
            <a
              className="mt-2 inline-block text-sm text-brand-700 underline"
              href={`/api/invoices/${result.invoiceId}/xml`}
            >
              تحميل XML
            </a>
          </div>
        )}
      </aside>
    </div>
  );
}
