import { notFound } from "next/navigation";
import { PrintView } from "@/components/invoices/PrintView";
import type { ReceiptData } from "@/components/invoices/Receipt";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { generateQRDataURL } from "@/lib/zatca/qr";

export const dynamic = "force-dynamic";

const typeLabel: Record<string, string> = {
  SIMPLIFIED: "فاتورة ضريبية مبسطة · B2C",
  STANDARD: "فاتورة ضريبية · B2B",
  SIMPLIFIED_CREDIT_NOTE: "إشعار دائن مبسط",
  STANDARD_CREDIT_NOTE: "إشعار دائن ضريبي",
  SIMPLIFIED_DEBIT_NOTE: "إشعار مدين مبسط",
  STANDARD_DEBIT_NOTE: "إشعار مدين ضريبي",
};

const statusLabel: Record<string, string> = {
  DRAFT: "مسودة",
  ISSUED: "مُصدرة",
  REPORTED: "تم الإبلاغ",
  CLEARED: "تم التخليص",
  REJECTED: "مرفوضة",
  CANCELLED: "ملغية",
};

export default async function PrintInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth();
  const { id } = await params;
  const invoice = await prisma.invoice.findFirst({
    where: { id, tenantId: user.tenantId },
    include: { lines: { orderBy: { lineNumber: "asc" } } },
  });
  if (!invoice) notFound();

  const qrDataUrl = invoice.qrCode ? await generateQRDataURL(invoice.qrCode) : "";
  const data: ReceiptData = {
    invoiceNumber: invoice.invoiceNumber,
    uuid: invoice.uuid,
    issueDate: invoice.issueDate.toISOString().slice(0, 10),
    issueTime: invoice.issueTime.toISOString().slice(11, 19),
    typeLabel: typeLabel[invoice.type] ?? invoice.type,
    statusLabel: statusLabel[invoice.status] ?? invoice.status,
    statusKey: invoice.status,
    sellerName: invoice.sellerName,
    sellerVatNumber: invoice.sellerVatNumber,
    sellerCrNumber: invoice.sellerCrNumber,
    sellerAddress: invoice.sellerAddress,
    buyerName: invoice.buyerName,
    buyerVatNumber: invoice.buyerVatNumber,
    buyerCrNumber: invoice.buyerCrNumber,
    buyerAddress: invoice.buyerAddress,
    subtotal: Number(invoice.subtotal),
    discount: Number(invoice.discountAmount),
    vatRate: Number(invoice.vatRate),
    vatAmount: Number(invoice.vatAmount),
    totalIncludingVat: Number(invoice.totalIncludingVat),
    paymentMethod: invoice.paymentMethod,
    notes: invoice.notes,
    documentCurrency: invoice.documentCurrency,
    fxRateToSar: Number(invoice.fxRateToSar),
    documentTotal: invoice.documentTotal ? Number(invoice.documentTotal) : undefined,
    lines: invoice.lines.map((line) => ({
      name: line.itemName,
      code: line.itemCode ?? line.barcode,
      quantity: Number(line.quantity),
      unitPrice: Number(line.unitPrice),
      taxRate: Number(line.taxRate),
      taxAmount: Number(line.taxAmount),
      lineTotal: Number(line.lineTotal),
    })),
  };

  return <PrintView data={data} qrDataUrl={qrDataUrl} />;
}
