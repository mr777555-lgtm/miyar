import { round2 } from "./utils";

export interface DocLineInput {
  productId?: string | null;
  itemName: string;
  itemCode?: string | null;
  description?: string | null;
  quantity: number;
  /** السعر الصافي قبل الضريبة — وهو المعتمد في عروض الأسعار وأوامر البيع B2B */
  unitPrice: number;
  discountAmount?: number;
  taxRate?: number;
}

export interface CalculatedDoc {
  lines: Array<{
    lineNumber: number;
    productId: string | null;
    itemName: string;
    itemCode: string | null;
    description: string | null;
    quantity: number;
    unitPrice: number;
    discountAmount: number;
    taxRate: number;
    taxAmount: number;
    lineTotal: number;
  }>;
  subtotal: number;
  discountAmount: number;
  totalExcludingVat: number;
  vatAmount: number;
  total: number;
}

/** حساب موحّد لعروض الأسعار وأوامر البيع (صافي + ضريبة 15%) */
export function calculateDocument(lines: DocLineInput[], defaultVatRate: number): CalculatedDoc {
  const mapped = lines.map((line, index) => {
    const quantity = Number(line.quantity);
    const unitPrice = Number(line.unitPrice);
    const taxRate = Number(line.taxRate ?? defaultVatRate);
    const discountInput = Number(line.discountAmount ?? 0);
    if (![quantity, unitPrice, taxRate, discountInput].every(Number.isFinite)) {
      throw new Error("DOCUMENT_INVALID_NUMBER");
    }
    const gross = round2(quantity * unitPrice);
    // الخصم لا يتجاوز قيمة السطر؛ وإلا ظهر صافٍ وضريبة سالبان في المستند.
    const discount = Math.min(Math.max(0, discountInput), gross);
    const net = round2(gross - discount);
    const tax = round2(net * taxRate);

    return {
      lineNumber: index + 1,
      productId: line.productId ?? null,
      itemName: line.itemName,
      itemCode: line.itemCode ?? null,
      description: line.description ?? null,
      quantity,
      unitPrice,
      discountAmount: discount,
      taxRate,
      taxAmount: tax,
      lineTotal: round2(net + tax),
    };
  });

  const subtotal = round2(mapped.reduce((s, l) => s + l.quantity * l.unitPrice, 0));
  const discountAmount = round2(mapped.reduce((s, l) => s + l.discountAmount, 0));
  const vatAmount = round2(mapped.reduce((s, l) => s + l.taxAmount, 0));
  const totalExcludingVat = round2(subtotal - discountAmount);

  return {
    lines: mapped,
    subtotal,
    discountAmount,
    totalExcludingVat,
    vatAmount,
    total: round2(totalExcludingVat + vatAmount),
  };
}
