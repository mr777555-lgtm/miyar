import { DocumentSheet, type DocumentLineView, type DocumentSheetData } from "@/components/documents/DocumentSheet";
import { paymentLabelOf, statusToneOf } from "@/lib/document-view";

/* نوع بيانات الفاتورة كما يستهلكها مسار الطباعة الحالي — مُبقى عليه للتوافق */
export interface ReceiptLine {
  name: string;
  code?: string | null;
  quantity: number;
  unitPrice: number;
  taxRate?: number;
  taxAmount?: number;
  lineTotal: number;
}

export interface ReceiptData {
  invoiceNumber: string;
  uuid?: string | null;
  issueDate: string;
  issueTime: string;
  typeLabel: string;
  statusLabel: string;
  statusKey?: string;
  sellerName: string;
  sellerVatNumber: string;
  sellerCrNumber: string | null;
  sellerAddress: string;
  buyerName: string | null;
  buyerVatNumber: string | null;
  buyerCrNumber: string | null;
  buyerAddress: string | null;
  subtotal: number;
  discount: number;
  vatRate: number;
  vatAmount: number;
  totalIncludingVat: number;
  paymentMethod: string;
  notes?: string | null;
  lines: ReceiptLine[];
}

/** تحويل بيانات الفاتورة إلى ورقة المستند الموحّدة (نفس تصميم عرض السعر وأمر البيع) */
export function receiptToDocument(data: ReceiptData, qrDataUrl: string): DocumentSheetData {
  const lines: DocumentLineView[] = data.lines.map((line) => ({
    name: line.name,
    code: line.code,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    taxRate: line.taxRate,
    taxAmount: line.taxAmount,
    lineTotal: line.lineTotal,
  }));

  return {
    kindLabel: data.typeLabel,
    number: data.invoiceNumber,
    statusLabel: data.statusLabel,
    tone: statusToneOf(data.statusKey ?? ""),
    issueDate: `${data.issueDate} · ${data.issueTime}`,
    meta: [
      { label: "طريقة الدفع", value: paymentLabelOf(data.paymentMethod) },
      { label: "العملة", value: "ريال سعودي (SAR)", ltr: true },
    ],
    steps: [
      { label: "عرض سعر" },
      { label: "أمر بيع" },
      { label: "فاتورة", value: data.invoiceNumber, active: true },
    ],
    sellerName: data.sellerName,
    sellerAddress: data.sellerAddress,
    sellerVatNumber: data.sellerVatNumber,
    sellerCrNumber: data.sellerCrNumber,
    buyerName: data.buyerName,
    buyerAddress: data.buyerAddress,
    buyerVatNumber: data.buyerVatNumber,
    buyerCrNumber: data.buyerCrNumber,
    lines,
    subtotal: data.subtotal,
    discount: data.discount,
    vatRate: data.vatRate,
    vatAmount: data.vatAmount,
    total: data.totalIncludingVat,
    notes: data.notes,
    uuid: data.uuid,
    qrDataUrl,
  };
}

export function Receipt({
  data,
  qrDataUrl,
  variant,
}: {
  data: ReceiptData;
  qrDataUrl: string;
  variant: "a4" | "thermal";
}) {
  return <DocumentSheet data={receiptToDocument(data, qrDataUrl)} variant={variant} />;
}
