"use client";

import { useEffect, useMemo, useState } from "react";
import { formatCurrency, round2 } from "@/lib/utils";

type Customer = {
  id: string; name: string; nameAr: string | null; type: string;
  vatNumber: string | null; crNumber: string | null; phone: string | null;
};

type Supplier = {
  id: string; name: string; nameAr: string | null; vatNumber: string | null;
};

type Product = {
  id: string; name: string; nameAr: string | null; sku: string | null;
  barcode: string | null; salePrice: string | number; purchasePrice?: string | number;
  vatRate: string | number; vatIncluded?: boolean;
};

type Line = {
  key: string; productId: string; name: string; code: string;
  description: string; quantity: string; unitPrice: string;
  discountAmount: string; taxRate: string;
};

type RateOption = {
  currency: string;
  rateToSar: string | number;
  effectiveDate: string | null;
  source: string | null;
};

const newLine = (taxRate = "0.15"): Line => ({
  key: Math.random().toString(36).slice(2),
  productId: "", name: "", code: "", description: "",
  quantity: "1", unitPrice: "", discountAmount: "0", taxRate,
});

function today(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

/** مفتاح لكل محاولة إرسال — يعمل حتى بلا Secure Context على الشبكة المحلية. */
function attemptKey(prefix: string) {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return `${prefix}-${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

const DEFAULT_TERMS =
  "1) الأسعار صافية قبل ضريبة القيمة المضافة 15%. 2) التسليم خلال 10 أيام عمل من استلام أمر البيع. " +
  "3) الضمان لمدة سنة ضد عيوب التصنيع. 4) السعر غير ملزم بعد انتهاء مدة الصلاحية.";

/** نموذج إنشاء موحّد لعروض الأسعار وأوامر البيع وأوامر الشراء */
export function DocumentForm({
  kind,
  onCreated,
}: {
  kind: "quotation" | "sales-order" | "purchase-order";
  onCreated: (id: string, number: string) => void;
}) {
  const isQuote = kind === "quotation";
  const isPurchase = kind === "purchase-order";
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [customerId, setCustomerId] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [date, setDate] = useState(today());
  const [secondDate, setSecondDate] = useState(today(14));
  const [reference, setReference] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("BANK_TRANSFER");
  const [currency, setCurrency] = useState("SAR");
  const [rateOptions, setRateOptions] = useState<RateOption[]>([]);
  const [notes, setNotes] = useState("");
  const [terms, setTerms] = useState(isQuote ? DEFAULT_TERMS : "");
  const [lines, setLines] = useState<Line[]>([newLine()]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const requests = isPurchase
      ? [fetch("/api/suppliers"), fetch("/api/products")]
      : [fetch("/api/customers"), fetch("/api/products")];
    Promise.all(requests)
      .then(async ([first, second]) => {
        const data = await first.json();
        if (isPurchase) setSuppliers(data.suppliers ?? []);
        else setCustomers(data.customers ?? []);
        setProducts((await second.json()).products ?? []);
      })
      .catch(() => setError(isPurchase ? "تعذّر تحميل الموردين والمنتجات" : "تعذّر تحميل العملاء والمنتجات"));
  }, [isPurchase]);

  // العملات المتاحة هي فقط ذات السعر المُثبَّت الساري بتاريخ المستند.
  useEffect(() => {
    if (isPurchase) return;
    fetch(`/api/exchange-rates?date=${encodeURIComponent(date)}`)
      .then(async (response) => (response.ok ? response.json() : { options: [] }))
      .then((data: { options?: RateOption[] }) => {
        const options = data.options ?? [];
        setRateOptions(options);
        setCurrency((current) => (options.some((item) => item.currency === current) ? current : "SAR"));
      })
      .catch(() => setRateOptions([]));
  }, [isPurchase, date]);

  const totals = useMemo(() => {
    let subtotal = 0, discount = 0, vat = 0;
    for (const l of lines) {
      const net = round2(Number(l.quantity || 0) * Number(l.unitPrice || 0) - Number(l.discountAmount || 0));
      subtotal += Number(l.quantity || 0) * Number(l.unitPrice || 0);
      discount += Number(l.discountAmount || 0);
      vat += round2(net * Number(l.taxRate || 0));
    }
    return { subtotal: round2(subtotal), discount: round2(discount), vat: round2(vat), total: round2(subtotal - discount + vat) };
  }, [lines]);

  const selectedRate = rateOptions.find((option) => option.currency === currency);
  const sarEquivalent = currency === "SAR" ? null : round2(totals.total * Number(selectedRate?.rateToSar ?? 0));

  function updateLine(key: string, patch: Partial<Line>) {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function chooseProduct(line: Line, productId: string) {
    const p = products.find((x) => x.id === productId);
    if (!p) return updateLine(line.key, { productId: "" });
    const rate = Number(p.vatRate ?? 0.15);
    const raw = Number(isPurchase ? p.purchasePrice ?? p.salePrice : p.salePrice);
    const price = !isPurchase && p.vatIncluded ? round2(raw / (1 + rate)) : round2(raw);
    updateLine(line.key, {
      productId: p.id,
      name: p.nameAr || p.name,
      code: p.sku ?? p.barcode ?? "",
      unitPrice: String(price),
      taxRate: String(rate),
      description: line.description || "",
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (isPurchase ? !supplierId : !customerId) return setError(isPurchase ? "اختر المورد أولاً" : "اختر العميل أولاً");
    if (lines.some((l) => !l.name.trim())) return setError("أدخل اسم الصنف لكل سطر");
    const badQty = lines.find((l) => !(Number(l.quantity) > 0));
    if (badQty) return setError(`الكمية لصنف «${badQty.name || "—"}» يجب أن تكون أكبر من صفر`);
    const overQty = lines.find((l) => Number(l.quantity) > 1_000_000);
    if (overQty) return setError(`الكمية لصنف «${overQty.name || "—"}» كبيرة جدًا`);
    const badPrice = lines.find((l) => !(Number(l.unitPrice) >= 0));
    if (badPrice) return setError(`سعر الوحدة لصنف «${badPrice.name || "—"}» غير صالح`);
    setSaving(true);
    try {
      const documentLines = lines.map((l) => ({
        productId: l.productId || null,
        itemName: l.name.trim(),
        itemCode: l.code || null,
        description: l.description || null,
        quantity: Number(l.quantity),
        unitPrice: Number(l.unitPrice),
        discountAmount: Number(l.discountAmount || 0),
        taxRate: Number(l.taxRate || 0),
      }));
      let endpoint: string;
      let payload: Record<string, unknown>;
      if (isPurchase) {
        endpoint = "/api/purchases/orders";
        payload = {
          supplierId,
          orderDate: date,
          expectedDate: secondDate || null,
          reference: reference || null,
          notes: notes || null,
          vatRate: 0.15,
          idempotencyKey: attemptKey("purchase-order"),
          lines: documentLines,
        };
      } else if (isQuote) {
        endpoint = "/api/quotations";
        payload = {
          customerId,
          issueDate: date,
          validUntil: secondDate,
          reference: reference || null,
          terms: terms || null,
          notes: notes || null,
          vatRate: 0.15,
          currency,
          rateDate: date,
          lines: documentLines,
        };
      } else {
        endpoint = "/api/sales-orders";
        payload = {
          customerId,
          orderDate: date,
          deliveryDate: secondDate || null,
          paymentMethod,
          notes: notes || null,
          vatRate: 0.15,
          currency,
          rateDate: date,
          lines: documentLines,
        };
      }
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "تعذّر إنشاء المستند");
        return;
      }
      onCreated(data.quotationId ?? data.salesOrderId ?? data.purchaseOrderId, data.number);
      setCustomerId(""); setSupplierId(""); setReference(""); setNotes("");
      setDate(today()); setSecondDate(today(14));
      setLines([newLine()]);
    } catch {
      setError("تعذّر الاتصال بالخادم");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <p className="rule-label">بيانات المستند / DOCUMENT HEADER</p>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {isPurchase ? (
          <div>
            <label className="label">المورد *</label>
            <select className="input" value={supplierId} onChange={(e) => setSupplierId(e.target.value)} required>
              <option value="">— اختر المورد —</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>{s.nameAr || s.name}{s.vatNumber ? ` · ${s.vatNumber}` : ""}</option>
              ))}
            </select>
          </div>
        ) : (
          <div>
            <label className="label">العميل *</label>
            <select className="input" value={customerId} onChange={(e) => setCustomerId(e.target.value)} required>
              <option value="">— اختر العميل —</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.nameAr || c.name}{c.vatNumber ? ` · ${c.vatNumber}` : ""}</option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className="label">{isQuote ? "تاريخ العرض" : isPurchase ? "تاريخ الطلب" : "تاريخ الأمر"}</label>
          <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div>
          <label className="label">{isQuote ? "صالح حتى" : isPurchase ? "التاريخ المتوقع" : "تاريخ التسليم"}</label>
          <input className="input" type="date" value={secondDate} onChange={(e) => setSecondDate(e.target.value)} />
        </div>
        {isQuote || isPurchase ? (
          <div>
            <label className="label">{isPurchase ? "رقم عرض المورد / المشروع" : "رقم الطلب / المشروع"}</label>
            <input className="input" value={reference} onChange={(e) => setReference(e.target.value)} placeholder={isPurchase ? "مثال: QUO-2026-88" : "مثال: PO-2026-114"} />
          </div>
        ) : (
          <div>
            <label className="label">طريقة الدفع</label>
            <select className="input" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
              <option value="BANK_TRANSFER">تحويل بنكي</option>
              <option value="CASH">نقدي</option>
              <option value="CARD">بطاقة</option>
              <option value="OTHER">أخرى</option>
            </select>
          </div>
        )}
        {!isPurchase && (
          <div>
            <label className="label">عملة العرض</label>
            <select className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {rateOptions.map((option) => (
                <option key={option.currency} value={option.currency}>
                  {option.currency}
                  {option.currency !== "SAR" ? ` · ${Number(option.rateToSar).toLocaleString("ar-SA-u-nu-latn", { maximumFractionDigits: 6 })} ريال` : ""}
                </option>
              ))}
              {!rateOptions.some((option) => option.currency === currency) && <option value={currency}>{currency}</option>}
            </select>
          </div>
        )}
      </div>

      <div className="overflow-x-auto border border-ink-900/15 bg-paper-50">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="bg-ink-900 text-[11px] font-bold text-paper-50">
            <tr>
              <th className="p-2 text-right">الصنف</th>
              <th className="p-2 text-right">الوصف / المواصفة</th>
              <th className="w-24 p-2 text-center">الكمية</th>
              <th className="w-36 p-2 text-center">سعر الوحدة</th>
              <th className="w-28 p-2 text-center">الخصم</th>
              <th className="w-24 p-2 text-center">الضريبة</th>
              <th className="w-32 p-2 text-left">المجموع</th>
              <th className="w-10 p-2" />
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => {
              const net = round2(Number(line.quantity || 0) * Number(line.unitPrice || 0) - Number(line.discountAmount || 0));
              const tax = round2(net * Number(line.taxRate || 0));
              return (
                <tr key={line.key} className="border-t border-ink-900/10 align-top odd:bg-paper-100/40">
                  <td className="p-2">
                    <select
                      className="input mb-1.5 !py-1.5 text-xs"
                      value={line.productId}
                      onChange={(e) => chooseProduct(line, e.target.value)}
                    >
                      <option value="">— صنف حر —</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>{p.nameAr || p.name} · {formatCurrency(Number(isPurchase ? p.purchasePrice ?? p.salePrice : p.salePrice))}</option>
                      ))}
                    </select>
                    <input className="input !py-1.5" value={line.name} onChange={(e) => updateLine(line.key, { name: e.target.value })} placeholder="اسم الصنف" />
                    <input className="input mt-1 !py-1 font-mono text-[10px]" value={line.code} onChange={(e) => updateLine(line.key, { code: e.target.value })} placeholder="رمز الصنف" />
                  </td>
                  <td className="p-2">
                    <textarea className="input min-h-[64px] resize-y !py-1.5 text-xs" value={line.description} onChange={(e) => updateLine(line.key, { description: e.target.value })} placeholder="المواصفة الفنية / الموديل" />
                  </td>
                  <td className="p-2">
                    <input
                      className={`input !px-1 text-center ${Number(line.quantity) > 0 ? "" : "!border-danger-400 !ring-2 !ring-danger-100"}`}
                      type="number" min="0" step="0.01" inputMode="decimal" dir="ltr"
                      value={line.quantity}
                      onChange={(e) => updateLine(line.key, { quantity: e.target.value })}
                      aria-label="الكمية" title="الكمية — تقبل الأعداد الصحيحة والكسور"
                    />
                  </td>
                  <td className="p-2"><input className="input !px-1 text-center" type="number" min="0" step="0.01" value={line.unitPrice} onChange={(e) => updateLine(line.key, { unitPrice: e.target.value })} placeholder="0.00" required /></td>
                  <td className="p-2"><input className="input !px-1 text-center" type="number" min="0" step="0.01" value={line.discountAmount} onChange={(e) => updateLine(line.key, { discountAmount: e.target.value })} /></td>
                  <td className="p-2">
                    <select className="input !px-1 text-center" value={line.taxRate} onChange={(e) => updateLine(line.key, { taxRate: e.target.value })}>
                      <option value="0.15">15%</option>
                      <option value="0">0%</option>
                    </select>
                  </td>
                  <td className="p-2 text-left font-mono text-[11px] font-bold tabular-nums text-ink-900" dir="ltr">{formatCurrency(round2(net + tax))}</td>
                  <td className="p-2">
                    <button type="button" className="border border-transparent p-1.5 text-ink-400 hover:border-danger-200 hover:bg-danger-50 hover:text-danger-600" onClick={() => setLines((p) => p.filter((x) => x.key !== line.key))} title="حذف السطر">✕</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <button type="button" className="btn w-full border border-dashed border-brass-300 bg-brass-50/40 text-brass-700 hover:bg-brass-50" onClick={() => setLines((p) => [...p, newLine()])}>
        + إضافة صنف
      </button>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-3">
          <div>
            <label className="label">ملاحظات</label>
            <textarea className="input min-h-[80px]" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="ملاحظات داخلية أو للعميل" />
          </div>
          {isQuote && (
            <div>
              <label className="label">الشروط والأحكام</label>
              <textarea className="input min-h-[90px]" value={terms} onChange={(e) => setTerms(e.target.value)} />
            </div>
          )}
        </div>
        <div className="border border-ink-900/15 bg-paper-50 p-4">
          <p className="rule-label">ملخّص المستند / LEDGER</p>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between text-ink-500"><span>المجموع قبل الضريبة</span><span className="font-mono" dir="ltr">{formatCurrency(totals.subtotal, currency)}</span></div>
            <div className="flex justify-between text-ink-500"><span>الخصم</span><span className="font-mono" dir="ltr">− {formatCurrency(totals.discount, currency)}</span></div>
            <div className="flex justify-between text-ink-500"><span>ضريبة القيمة المضافة 15%</span><span className="font-mono" dir="ltr">{formatCurrency(totals.vat, currency)}</span></div>
            <div className="mt-3 flex items-center justify-between border-2 border-ink-900 bg-ink-950 px-3 py-2.5 text-paper-50">
              <span className="font-bold">الإجمالي ({currency})</span>
              <span className="font-mono text-lg font-bold tabular-nums" dir="ltr">{formatCurrency(totals.total, currency)}</span>
            </div>
            {!isPurchase && sarEquivalent !== null && (
              <div className="flex justify-between border-t border-ink-900/15 pt-2 text-ink-600">
                <span>المعادل بالريال (السعر المُثبَّت)</span>
                <span className="font-mono font-bold tabular-nums" dir="ltr">{formatCurrency(sarEquivalent, "SAR")}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {error && <p className="border-r-2 border-danger-500 bg-danger-50 px-3 py-2 text-sm font-bold text-danger-700">{error}</p>}
      <div className="flex justify-end">
        <button className="btn-primary px-8" disabled={saving}>
          {saving ? "جارٍ الإنشاء…" : isQuote ? "إنشاء عرض السعر" : isPurchase ? "إنشاء أمر الشراء" : "إنشاء أمر البيع"}
        </button>
      </div>
    </form>
  );
}
