"use client";

import { DocumentPrintView } from "@/components/documents/DocumentPrintView";
import { receiptToDocument, type ReceiptData } from "./Receipt";

/** نافذة طباعة الفاتورة — تستخدم نفس شريط وأوراق المستندات الأخرى */
export function PrintView({ data, qrDataUrl }: { data: ReceiptData; qrDataUrl: string }) {
  return <DocumentPrintView data={receiptToDocument(data, qrDataUrl)} title="طباعة الفاتورة" />;
}
