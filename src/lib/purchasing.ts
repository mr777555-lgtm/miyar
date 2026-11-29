import { HttpError } from "./errors";

/**
 * منطق المشتريات الخالص (بلا Prisma): انتقالات الحالة وتخطيط الاستلام.
 * يُستخدم من مسارات API ويُختبر مباشرةً في اختبارات الانحدار.
 */
export type PurchaseOrderStatus =
  | "DRAFT"
  | "APPROVED"
  | "PARTIALLY_RECEIVED"
  | "RECEIVED"
  | "CANCELLED";

export const PURCHASE_TRANSITIONS: Record<PurchaseOrderStatus, PurchaseOrderStatus[]> = {
  DRAFT: ["APPROVED", "CANCELLED"],
  APPROVED: ["CANCELLED"],
  PARTIALLY_RECEIVED: [],
  RECEIVED: [],
  CANCELLED: [],
};

export function assertPurchaseTransition(from: PurchaseOrderStatus, to: PurchaseOrderStatus): void {
  if (!PURCHASE_TRANSITIONS[from].includes(to)) {
    throw new HttpError(409, `لا يمكن تغيير حالة أمر الشراء من ${from} إلى ${to}`);
  }
}

export type ReceiptLine = {
  id: string;
  productId: string | null;
  itemName: string;
  quantity: number;
  receivedQuantity: number;
};

export type ReceiptPlan = {
  planned: Array<{ line: ReceiptLine; quantity: number }>;
  allReceived: boolean;
  status: "PARTIALLY_RECEIVED" | "RECEIVED";
};

const EPSILON = 0.0001;

/**
 * الاستلام الجزئي مسموح، لكن التجاوز عن الكمية المتبقية أو إرسال معرّف صنف
 * لا ينتمي للأمر يُرفض. الكميات المطلوبة اختيارية؛ الغياب يعني «كل المتبقي».
 */
export function planReceipt(lines: ReceiptLine[], requested: Record<string, unknown>): ReceiptPlan {
  const known = new Set(lines.map((line) => line.id));
  for (const id of Object.keys(requested)) {
    if (!known.has(id)) throw new HttpError(422, "معرّف صنف غير تابع لأمر الشراء");
  }

  const planned: ReceiptPlan["planned"] = [];
  for (const line of lines) {
    const remaining = Number(line.quantity) - Number(line.receivedQuantity);
    if (!Number.isFinite(remaining) || remaining <= EPSILON) continue;
    const raw = requested[line.id];
    if (raw === undefined || raw === null || raw === "") {
      planned.push({ line, quantity: remaining });
      continue;
    }
    const quantity = Number(raw);
    if (!Number.isFinite(quantity) || quantity < 0) {
      throw new HttpError(422, `كمية غير صالحة لصنف «${line.itemName}»`);
    }
    if (quantity > remaining + EPSILON) {
      throw new HttpError(
        422,
        `الكمية المستلمة لصنف «${line.itemName}» تتجاوز المتبقي (${remaining})`,
      );
    }
    if (quantity > EPSILON) planned.push({ line, quantity });
  }

  if (planned.length === 0) throw new HttpError(409, "أمر الشراء مستلم بالكامل");

  const allReceived = lines.every((line) => {
    const picked = planned.find((item) => item.line.id === line.id)?.quantity ?? 0;
    return Number(line.receivedQuantity) + picked >= Number(line.quantity) - EPSILON;
  });
  return { planned, allReceived, status: allReceived ? "RECEIVED" : "PARTIALLY_RECEIVED" };
}

/** لا يُلغى أمر بدأ الاستلام فعلياً — القيد المخزوني لا يُعكس تلقائياً. */
export function assertCancellable(status: PurchaseOrderStatus, receivedQuantity: number): void {
  assertPurchaseTransition(status, "CANCELLED");
  if (receivedQuantity > EPSILON) {
    throw new HttpError(409, "لا يمكن إلغاء أمر شراء بدأ استلامه — راجع المخزون أولاً");
  }
}

export type InvoiceableLine = {
  id: string;
  productId: string | null;
  itemName: string;
  itemCode: string | null;
  description: string | null;
  quantity: number;
  receivedQuantity: number;
  invoicedQuantity: number;
  unitPrice: number;
  discountAmount: number;
  taxRate: number;
};

export type PlannedInvoiceLine = {
  purchaseOrderLineId: string;
  quantity: number;
  productId: string | null;
  itemName: string;
  itemCode: string | null;
  description: string | null;
  unitPrice: number;
  discountAmount: number;
  taxRate: number;
};

/**
 * فاتورة المورد تُبنى من الكميات المستلمة فقط، مطروحاً منها ما فُوتر بفاتورة مرحّلة.
 * الفاتورة الملغاة تُحرّر كميتها من جديد لأن قيدها عُكس. لا يُسمح بتجاوز المتبقي
 * ولا بصنف خارج الأمر ولا بتكرار الصنف في الفاتورة نفسها.
 */
export function planSupplierInvoiceLines(
  lines: InvoiceableLine[],
  requested: Array<{ purchaseOrderLineId: string; quantity: number }>,
): PlannedInvoiceLine[] {
  if (requested.length === 0) throw new HttpError(422, "الفاتورة تحتاج صنفاً واحداً على الأقل");
  const byId = new Map(lines.map((line) => [line.id, line]));
  const seen = new Set<string>();

  return requested.map((request) => {
    const line = byId.get(request.purchaseOrderLineId);
    if (!line) throw new HttpError(422, "صنف الفاتورة غير تابع لأمر الشراء");
    if (seen.has(line.id)) throw new HttpError(422, "الصنف مكرر في الفاتورة");
    seen.add(line.id);

    const available = Number(line.receivedQuantity) - Number(line.invoicedQuantity);
    const quantity = Number(request.quantity);
    if (!Number.isFinite(quantity) || quantity <= EPSILON) {
      throw new HttpError(422, `كمية غير صالحة لصنف «${line.itemName}»`);
    }
    if (!Number.isFinite(available) || quantity > available + EPSILON) {
      throw new HttpError(
        422,
        `الكمية المتبقية القابلة للفوترة لصنف «${line.itemName}» هي ${Math.max(0, available)}`,
      );
    }
    // الخصم يُوزَّع بنسبة الكمية المفوترة حتى لا يتجاوز خصم السطر الأصلي.
    const ratio = Number(line.quantity) > 0 ? quantity / Number(line.quantity) : 0;
    return {
      purchaseOrderLineId: line.id,
      quantity,
      productId: line.productId,
      itemName: line.itemName,
      itemCode: line.itemCode,
      description: line.description,
      unitPrice: Number(line.unitPrice),
      discountAmount: Number(line.discountAmount) * ratio,
      taxRate: Number(line.taxRate),
    };
  });
}
