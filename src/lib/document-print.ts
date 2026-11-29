import type { DocumentSheetData } from "@/components/documents/DocumentSheet";
import { paymentLabelOf, quotationStatusLabel, salesOrderStatusLabel, statusToneOf } from "./document-view";
import { formatDateAr } from "./utils";

type Seller = { name: string; nameAr: string | null; vatNumber: string; crNumber: string | null; address: string };
type Buyer = { name: string; nameAr: string | null; vatNumber: string | null; crNumber: string | null; address: string | null; phone: string | null } | null;
type PrintLine = {
  itemName: string; itemCode: string | null; description: string | null;
  quantity: unknown; unitPrice: unknown; discountAmount: unknown; taxRate: unknown;
  taxAmount: unknown; lineTotal: unknown; invoicedQuantity?: unknown;
};

function sellerOf(tenant: Seller) {
  return {
    sellerName: tenant.nameAr ?? tenant.name,
    sellerAddress: tenant.address,
    sellerVatNumber: tenant.vatNumber,
    sellerCrNumber: tenant.crNumber,
  };
}

function buyerOf(customer: Buyer) {
  return {
    buyerName: customer ? customer.nameAr ?? customer.name : null,
    buyerAddress: customer?.address ?? null,
    buyerPhone: customer?.phone ?? null,
    buyerVatNumber: customer?.vatNumber ?? null,
    buyerCrNumber: customer?.crNumber ?? null,
  };
}

export function quotationToDocument(q: {
  number: string; status: string; issueDate: Date | string; validUntil: Date | string;
  reference: string | null; notes: string | null; terms: string | null;
  subtotal: unknown; discountAmount: unknown; vatRate: unknown; vatAmount: unknown; total: unknown;
  documentCurrency?: string; fxRateToSar?: unknown;
  lines: PrintLine[]; customer: Buyer;
}, tenant: Seller): DocumentSheetData {
  const currency = q.documentCurrency ?? "SAR";
  return {
    kindLabel: "عرض سعر",
    number: q.number,
    statusLabel: quotationStatusLabel[q.status as keyof typeof quotationStatusLabel] ?? q.status,
    tone: statusToneOf(q.status),
    issueDate: formatDateAr(q.issueDate),
    meta: [
      { label: "صالح حتى", value: formatDateAr(q.validUntil) },
      { label: "رقم المرجع", value: q.reference ?? "—", ltr: Boolean(q.reference) },
      { label: "العملة", value: currency === "SAR" ? "ريال سعودي (SAR)" : currency, ltr: true },
    ],
    steps: [
      { label: "عرض سعر", value: q.number, active: true },
      { label: "أمر بيع" },
      { label: "فاتورة" },
    ],
    ...sellerOf(tenant),
    ...buyerOf(q.customer),
    lines: q.lines.map((l) => ({
      name: l.itemName, code: l.itemCode, description: l.description,
      quantity: Number(l.quantity), unitPrice: Number(l.unitPrice),
      discountAmount: Number(l.discountAmount), taxRate: Number(l.taxRate),
      taxAmount: Number(l.taxAmount), lineTotal: Number(l.lineTotal),
    })),
    subtotal: Number(q.subtotal),
    discount: Number(q.discountAmount),
    vatRate: Number(q.vatRate),
    vatAmount: Number(q.vatAmount),
    total: Number(q.total),
    documentCurrency: currency,
    fxRateToSar: q.fxRateToSar === undefined ? undefined : Number(q.fxRateToSar),
    notes: q.notes,
    terms: q.terms,
    signatureLabels: ["اعتماد المورد", "قبول العميل"],
    badges: ["عرض غير ملزم — صالح حتى تاريخ الاستلام"],
  };
}

export function salesOrderToDocument(o: {
  number: string; status: string; orderDate: Date | string; deliveryDate: Date | string | null;
  paymentMethod: string; notes: string | null; stockReserved: boolean;
  quotation: { number: string } | null;
  subtotal: unknown; discountAmount: unknown; vatRate: unknown; vatAmount: unknown; total: unknown;
  documentCurrency?: string; fxRateToSar?: unknown;
  lines: PrintLine[]; customer: Buyer;
}, tenant: Seller): DocumentSheetData {
  const currency = o.documentCurrency ?? "SAR";
  const badges: string[] = [];
  if (o.stockReserved) badges.push("المخزون محجوز");
  if (o.status === "PARTIALLY_INVOICED") badges.push("هناك فواتير جزئية");

  return {
    kindLabel: "أمر بيع",
    number: o.number,
    statusLabel: salesOrderStatusLabel[o.status as keyof typeof salesOrderStatusLabel] ?? o.status,
    tone: statusToneOf(o.status),
    issueDate: formatDateAr(o.orderDate),
    meta: [
      { label: "تاريخ التسليم", value: o.deliveryDate ? formatDateAr(o.deliveryDate) : "—" },
      { label: "الدفع", value: paymentLabelOf(o.paymentMethod) },
      { label: "العملة", value: currency === "SAR" ? "ريال سعودي (SAR)" : currency, ltr: true },
    ],
    steps: [
      { label: "عرض سعر", value: o.quotation?.number },
      { label: "أمر بيع", value: o.number, active: true },
      { label: "فاتورة" },
    ],
    ...sellerOf(tenant),
    ...buyerOf(o.customer),
    lines: o.lines.map((l) => ({
      name: l.itemName, code: l.itemCode, description: l.description,
      quantity: Number(l.quantity), unitPrice: Number(l.unitPrice),
      discountAmount: Number(l.discountAmount), taxRate: Number(l.taxRate),
      taxAmount: Number(l.taxAmount), lineTotal: Number(l.lineTotal),
      invoicedQuantity: l.invoicedQuantity === undefined ? undefined : Number(l.invoicedQuantity),
    })),
    subtotal: Number(o.subtotal),
    discount: Number(o.discountAmount),
    vatRate: Number(o.vatRate),
    vatAmount: Number(o.vatAmount),
    total: Number(o.total),
    documentCurrency: currency,
    fxRateToSar: o.fxRateToSar === undefined ? undefined : Number(o.fxRateToSar),
    notes: o.notes,
    signatureLabels: ["جهة التجهيز", "استلام العميل"],
    badges,
  };
}
