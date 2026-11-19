import { z } from "zod";

export const invoiceLineSchema = z.object({
  productId: z.string().uuid().optional().nullable(),
  name: z.string().min(1, "اسم الصنف مطلوب"),
  code: z.string().optional().nullable(),
  barcode: z.string().optional().nullable(),
  quantity: z.coerce.number().positive("الكمية يجب أن تكون أكبر من صفر"),
  unitPrice: z.coerce.number().nonnegative(),
  discountAmount: z.coerce.number().nonnegative().optional(),
  taxRate: z.coerce.number().min(0).max(1).optional(),
});

export const createInvoiceSchema = z.object({
  customerId: z.string().uuid().optional().nullable(),
  type: z.enum([
    "SIMPLIFIED",
    "STANDARD",
    "SIMPLIFIED_CREDIT_NOTE",
    "STANDARD_CREDIT_NOTE",
    "SIMPLIFIED_DEBIT_NOTE",
    "STANDARD_DEBIT_NOTE",
  ]),
  paymentMethod: z.enum(["CASH", "CARD", "BANK_TRANSFER", "APPLE_PAY", "OTHER"]),
  lines: z.array(invoiceLineSchema).min(1, "الفاتورة تحتاج صنفًا واحدًا على الأقل"),
  notes: z.string().optional(),
  sign: z.boolean().optional(),
  /** أسعار الأصناف المدخلة شاملة ضريبة القيمة المضافة (تُحوَّل إلى صافي قبل احتسابها) */
  pricesIncludeVat: z.boolean().optional(),
  /** مفتاح منع التكرار عند إعادة إرسال فاتورة أُنجزت أثناء انقطاع الاتصال */
  idempotencyKey: z.string().min(8).max(120).optional(),
});

export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;
