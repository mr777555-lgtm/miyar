import { createHash } from "node:crypto";

/**
 * تجزئة الفاتورة حسب متطلبات ZATCA:
 *  - SHA-256
 *  - بترميز Base64
 *  - تُحسب على XML مُوحّد (Canonical) بدون تصريح XML والتعليقات والمسافات بين الوسوم.
 *
 * ملاحظة: التنCanonical الكامل (C14N) وفق W3C يتطلب معالج XML. هذه الدالة تُطبّق
 * تسويةً عمليةً مناسبة لل xml الذي ينتجه مُولّد UBL في هذا المشروع، ويجب التحقق
 * منها مقابل بيئة sandbox الرسمية قبل الإنتاج.
 */
export function canonicalizeXml(xml: string): string {
  return xml
    .replace(/<\?xml[^>]*\?>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/>\s+</g, "><")
    .trim();
}

export function sha256Base64(input: string | Buffer): string {
  return createHash("sha256").update(input).digest("base64");
}

export function computeInvoiceHash(xml: string): string {
  return sha256Base64(canonicalizeXml(xml));
}

/**
 * قيمة previousHash للفاتورة الأولى في السلسلة.
 * يمكن تجاوزها عبر متغير البيئة ZATCA_FIRST_PREVIOUS_HASH.
 */
export const FIRST_INVOICE_HASH =
  process.env.ZATCA_FIRST_PREVIOUS_HASH ??
  "NWZiMWZjYzQxM2Y4ZjlkMjE3ZjA1NmQ0Y2RkOTM2NjI2N2E1ZjI0ZTQxM2M=";
