import { z } from "zod";
import { isoDateSchema } from "./document";

export const invoiceLineSchema = z.object({
  productId: z.string().uuid().optional().nullable(),
  name: z.string().min(1, "اسم الصنف مطلوب"),
  code: z.string().optional().nullable(),
  barcode: z.string().optional().nullable(),
  quantity: z.coerce.number().finite().positive("الكمية يجب أن تكون أكبر من صفر"),
  unitPrice: z.coerce.number().finite().nonnegative(),
  discountAmount: z.coerce.number().finite().nonnegative().optional(),
  taxRate: z.coerce.number().finite().min(0).max(1).optional(),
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
  lines: z.array(invoiceLineSchema).min(1, "الفاتورة تحتاج صنفًا واحدًا على الأقل").max(200, "عدد أصناف الفاتورة يتجاوز الحد المسموح"),
  notes: z.string().optional(),
  /** أسعار الأصناف المدخلة شاملة ضريبة القيمة المضافة (تُحوَّل إلى صافي قبل احتسابها) */
  pricesIncludeVat: z.boolean().optional(),
  /** عملة عرض الفاتورة للعميل؛ القيد وZATCA يظلان بالريال */
  currency: z.string().trim().regex(/^[A-Za-z]{3}$/, "رمز العملة يجب أن يتكوّن من 3 أحرف").optional(),
  rateDate: isoDateSchema.optional(),
  /** مفتاح منع التكرار عند إعادة إرسال فاتورة أُنجزت أثناء انقطاع الاتصال */
  idempotencyKey: z.string().min(8).max(120).optional(),
}).superRefine((data, ctx) => {
  // مسار الإشعارات يحتاج مبالغ سالبة ومرجع فاتورة وعكساً محاسبياً؛ لم يُنفَّذ بعد،
  // فقبول هنا يزيد الإيراد والضريبة خطأً ويُنتج UBL مرفوضاً.
  if (data.type.endsWith("_CREDIT_NOTE") || data.type.endsWith("_DEBIT_NOTE")) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["type"],
      message: "إشعارات الدائن/المدين غير مفعّلة حالياً؛ استخدم فاتورة إلغاء/تعديل من واجهة الفواتير",
    });
  }
  data.lines.forEach((line, index) => {
    if ((line.discountAmount ?? 0) > line.quantity * line.unitPrice) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["lines", index, "discountAmount"], message: "الخصم لا يتجاوز قيمة الصنف" });
    }
  });
});

export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;
