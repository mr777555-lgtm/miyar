import { z } from "zod";

/** تاريخ تقويمي صالح بصيغة YYYY-MM-DD — يمنع Invalid Date والتحويل الصامت (2026-02-30). */
export const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "التاريخ يجب أن يكون YYYY-MM-DD").refine((value) => {
  const [year, month, day] = value.split("-").map(Number);
  // Date.UTC(two-digit-year) يعامل السنة 0026 كـ 1926؛ setUTCFullYear يتجنب ذلك.
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(0, 0, 0, 0);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}, "تاريخ غير صالح");

export const documentLineSchema = z.object({
  productId: z.string().uuid().optional().nullable(),
  itemName: z.string().min(1, "اسم الصنف مطلوب"),
  itemCode: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
  quantity: z.coerce.number().finite().positive("الكمية يجب أن تكون أكبر من صفر"),
  unitPrice: z.coerce.number().finite().nonnegative(),
  discountAmount: z.coerce.number().finite().nonnegative().optional(),
  taxRate: z.coerce.number().finite().min(0).max(1).optional(),
});

export const createQuotationSchema = z.object({
  customerId: z.string().uuid(),
  issueDate: isoDateSchema,
  validUntil: isoDateSchema,
  reference: z.string().max(120).optional().nullable(),
  notes: z.string().optional().nullable(),
  terms: z.string().optional().nullable(),
  vatRate: z.coerce.number().min(0).max(1).optional(),
  /** عملة عرض المستند؛ تُحلَّل على الخادم مقابل سعر مُثبَّت، ولا يُقبل سعر من العميل */
  currency: z.string().trim().regex(/^[A-Za-z]{3}$/, "رمز العملة يجب أن يتكوّن من 3 أحرف").optional(),
  rateDate: isoDateSchema.optional(),
  lines: z.array(documentLineSchema).min(1, "المستند يحتاج صنفًا واحدًا على الأقل").max(200, "عدد الأصناف يتجاوز الحد المسموح"),
}).superRefine((data, ctx) => {
  if (data.validUntil < data.issueDate) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["validUntil"], message: "تاريخ الصلاحية يجب أن يكون بعد تاريخ الإصدار" });
  }
  data.lines.forEach((line, index) => {
    if ((line.discountAmount ?? 0) > line.quantity * line.unitPrice) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["lines", index, "discountAmount"], message: "الخصم لا يتجاوز قيمة الصنف" });
    }
  });
});

export const createSalesOrderSchema = z.object({
  customerId: z.string().uuid(),
  quotationId: z.string().uuid().optional().nullable(),
  orderDate: isoDateSchema,
  deliveryDate: isoDateSchema.optional().nullable(),
  paymentMethod: z.enum(["CASH", "CARD", "BANK_TRANSFER", "APPLE_PAY", "OTHER"]).optional(),
  notes: z.string().optional().nullable(),
  vatRate: z.coerce.number().min(0).max(1).optional(),
  /** عملة عرض المستند؛ تُحلَّل على الخادم مقابل سعر مُثبَّت، ولا يُقبل سعر من العميل */
  currency: z.string().trim().regex(/^[A-Za-z]{3}$/, "رمز العملة يجب أن يتكوّن من 3 أحرف").optional(),
  rateDate: isoDateSchema.optional(),
  lines: z.array(documentLineSchema).min(1, "المستند يحتاج صنفًا واحدًا على الأقل").max(200, "عدد الأصناف يتجاوز الحد المسموح"),
}).superRefine((data, ctx) => {
  if (data.deliveryDate && data.deliveryDate < data.orderDate) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["deliveryDate"], message: "تاريخ التسليم يجب أن يكون بعد تاريخ الطلب" });
  }
  data.lines.forEach((line, index) => {
    if ((line.discountAmount ?? 0) > line.quantity * line.unitPrice) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["lines", index, "discountAmount"], message: "الخصم لا يتجاوز قيمة الصنف" });
    }
  });
});

export const createSupplierSchema = z.object({
  name: z.string().min(2, "اسم المورد مطلوب").max(200),
  nameAr: z.string().max(200).optional().nullable(),
  vatNumber: z.string().regex(/^\d{15}$/, "الرقم الضريبي يجب أن يتكوّن من 15 رقمًا").optional().nullable(),
  crNumber: z.string().max(50).optional().nullable(),
  contactName: z.string().max(120).optional().nullable(),
  phone: z.string().max(50).optional().nullable(),
  email: z.string().email("بريد إلكتروني غير صالح").max(120).optional().nullable(),
  address: z.string().max(1000).optional().nullable(),
  isActive: z.boolean().optional(),
  idempotencyKey: z.string().optional(),
});

export const createPurchaseOrderSchema = z.object({
  supplierId: z.string().uuid(),
  orderDate: isoDateSchema,
  expectedDate: isoDateSchema.optional().nullable(),
  reference: z.string().max(120).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  vatRate: z.coerce.number().min(0).max(1).optional(),
  idempotencyKey: z.string().optional(),
  lines: z.array(documentLineSchema).min(1, "أمر الشراء يحتاج صنفًا واحدًا على الأقل").max(200, "عدد الأصناف يتجاوز الحد المسموح"),
}).superRefine((data, ctx) => {
  if (data.expectedDate && data.expectedDate < data.orderDate) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["expectedDate"], message: "تاريخ التوقع لا يمكن أن يكون قبل تاريخ الطلب" });
  }
  data.lines.forEach((line, index) => {
    if ((line.discountAmount ?? 0) > line.quantity * line.unitPrice) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["lines", index, "discountAmount"], message: "الخصم لا يتجاوز قيمة الصنف" });
    }
  });
});

export const receivePurchaseOrderSchema = z.object({
  quantities: z.record(z.string().uuid(), z.coerce.number().finite().nonnegative()).optional(),
  idempotencyKey: z.string().optional(),
  note: z.string().max(500).optional().nullable(),
});

export const supplierInvoiceLineSchema = z.object({
  purchaseOrderLineId: z.string().uuid(),
  quantity: z.coerce.number().finite().positive("الكمية يجب أن تكون أكبر من صفر"),
});

export const createSupplierInvoiceSchema = z.object({
  purchaseOrderId: z.string().uuid(),
  invoiceDate: isoDateSchema,
  dueDate: isoDateSchema.optional().nullable(),
  supplierReference: z.string().max(120).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  vatRate: z.coerce.number().min(0).max(1).optional(),
  idempotencyKey: z.string().optional(),
  lines: z.array(supplierInvoiceLineSchema).min(1, "الفاتورة تحتاج صنفاً واحداً على الأقل").max(200, "عدد الأصناف يتجاوز الحد المسموح"),
}).superRefine((data, ctx) => {
  if (data.dueDate && data.dueDate < data.invoiceDate) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["dueDate"], message: "تاريخ الاستحقاق لا يمكن أن يكون قبل تاريخ الفاتورة" });
  }
  const seen = new Set<string>();
  data.lines.forEach((line, index) => {
    if (seen.has(line.purchaseOrderLineId)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["lines", index, "purchaseOrderLineId"], message: "الصنف مكرر في الفاتورة" });
    }
    seen.add(line.purchaseOrderLineId);
  });
});

export const paySupplierInvoiceSchema = z.object({
  date: isoDateSchema,
  accountId: z.string().uuid(),
  accountKind: z.enum(["CASH", "BANK"]).default("CASH"),
  method: z.enum(["CASH", "CARD", "BANK_TRANSFER", "APPLE_PAY", "OTHER"]).default("CASH"),
  amount: z.coerce.number().finite().positive("المبلغ يجب أن يكون أكبر من صفر"),
  reference: z.string().max(120).optional().nullable(),
  description: z.string().max(2000).optional().nullable(),
  idempotencyKey: z.string().optional(),
});

export const cancelSupplierInvoiceSchema = z.object({
  reason: z.string().max(500).optional().nullable(),
  idempotencyKey: z.string().optional(),
});

export const documentStatusSchema = z.object({
  status: z.enum([
    "DRAFT", "SENT", "ACCEPTED", "REJECTED", "EXPIRED", "CONVERTED", "CANCELLED",
    "CONFIRMED", "PARTIALLY_INVOICED", "INVOICED", "DELIVERED",
  ]),
});
