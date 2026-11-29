import { round2 } from "../utils";

/**
 * حساب سطر الفاتورة. الفرق الجوهري بين السعر الشامل وغير الشامل:
 * - السعر غير الشامل: الخصم يُطرح من الأساس ثم تُحسب الضريبة على الصافي.
 * - السعر الشامل: الخصم يُطرح من *المبلغ الشامل أولاً*، ثم يُشتق الصافي
 *   والضريبة من المبلغ الشامل بعد الخصم. طرح الخصم من الأساس قبل الضريبة
 *   (السلوك السابق) كان يُبقي الضريبة على المبلغ قبل الخصم ويُخفض الوعاء خطأً.
 */
export type InvoiceLineAmountInput = {
  quantity: number;
  unitPrice: number;
  taxRate: number;
  discountAmount?: number;
  pricesIncludeVat: boolean;
};

export type InvoiceLineAmounts = {
  quantity: number;
  /** سعر الوحدة الصافي بعد الخصم — القيمة المخزّنة والمستخدمة في UBL PriceAmount */
  unitPrice: number;
  discountAmount: number;
  taxRate: number;
  taxAmount: number;
  /** الصافي الخاضع للضريبة بعد الخصم */
  net: number;
  /** الأساس قبل الخصم (يُستخدم في LineExtensionAmount مع خصم على مستوى المستند) */
  base: number;
  lineTotal: number;
};

export function calculateInvoiceLineAmounts(input: InvoiceLineAmountInput): InvoiceLineAmounts {
  const quantity = Number(input.quantity);
  const rawUnitPrice = Number(input.unitPrice);
  const taxRate = Number(input.taxRate);
  const inclusive = Boolean(input.pricesIncludeVat);

  const gross = round2(quantity * rawUnitPrice);
  // الخصم لا يتجاوز قيمة السطر؛ وإلا ظهرت مبالغ وضريبة سالبة في الفاتورة وQR.
  const discount = Math.min(Math.abs(Number(input.discountAmount ?? 0)), gross);
  const payable = round2(gross - discount);
  const base = inclusive ? round2(gross / (1 + taxRate)) : gross;
  const net = inclusive ? round2(payable / (1 + taxRate)) : round2(base - discount);
  const taxAmount = inclusive ? round2(payable - net) : round2(net * taxRate);
  const unitPrice = inclusive && quantity > 0 ? round2(net / quantity) : rawUnitPrice;

  return {
    quantity,
    unitPrice,
    discountAmount: discount,
    taxRate,
    taxAmount,
    net,
    base,
    lineTotal: round2(net + taxAmount),
  };
}
