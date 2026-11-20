/**
 * ترميز TLV (Tag-Length-Value) المستخدم في رمز QR الخاص بـ ZATCA.
 *
 * الحقول الخمسة الإلزامية:
 *  1 = اسم البائع
 *  2 = الرقم الضريبي للبائع
 *  3 = تاريخ ووقت الفاتورة (ISO 8601)
 *  4 = إجمالي الفاتورة شامل الضريبة
 *  5 = إجمالي ضريبة القيمة المضافة
 *
 * الناتج يُرمّز Base64 ويُوضع داخل العنصر QR في ملف UBL XML.
 */

import { round2 } from "../utils";

export interface TLVField {
  tag: number;
  value: string;
}

export interface InvoiceQRData {
  sellerName: string;
  vatNumber: string;
  /** صيغة ISO 8601، يُفضّل مع الإزاحة مثل 2026-11-17T10:30:00+03:00 */
  timestamp: string;
  total: number | string;
  vatAmount: number | string;
}

/** تنسيق المبلغ إلى رقمين بعد الفاصلة كما تشترط ZATCA */
export function formatAmount(value: number | string): string {
  const n = typeof value === "string" ? Number(value) : value;
  if (!Number.isFinite(n)) throw new Error("Invalid amount for QR");
  return round2(n).toFixed(2);
}

export function encodeTLV(fields: TLVField[]): Buffer {
  const chunks: Buffer[] = [];
  for (const field of fields) {
    if (!Number.isInteger(field.tag) || field.tag < 0 || field.tag > 255) {
      throw new Error(`TLV tag outside byte range: ${field.tag}`);
    }
    const valueBuffer = Buffer.from(field.value ?? "", "utf8");
    if (valueBuffer.length > 255) {
      throw new Error(`TLV field ${field.tag} exceeds 255 bytes`);
    }
    chunks.push(Buffer.from([field.tag, valueBuffer.length]), valueBuffer);
  }
  return Buffer.concat(chunks);
}

export function generateInvoiceQRBase64(data: InvoiceQRData): string {
  const fields: TLVField[] = [
    { tag: 1, value: data.sellerName },
    { tag: 2, value: data.vatNumber },
    { tag: 3, value: data.timestamp },
    { tag: 4, value: formatAmount(data.total) },
    { tag: 5, value: formatAmount(data.vatAmount) },
  ];
  return encodeTLV(fields).toString("base64");
}

/** فك الترميز لأغراض التحقق والاختبار */
export function decodeTLV(buffer: Buffer): TLVField[] {
  const result: TLVField[] = [];
  let offset = 0;
  while (offset < buffer.length) {
    const tag = buffer[offset];
    const length = buffer[offset + 1];
    const value = buffer.subarray(offset + 2, offset + 2 + length).toString("utf8");
    result.push({ tag, value });
    offset += 2 + length;
  }
  return result;
}
