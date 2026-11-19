import { z } from "zod";

export const documentLineSchema = z.object({
  productId: z.string().uuid().optional().nullable(),
  itemName: z.string().min(1, "اسم الصنف مطلوب"),
  itemCode: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
  quantity: z.coerce.number().positive("الكمية يجب أن تكون أكبر من صفر"),
  unitPrice: z.coerce.number().nonnegative(),
  discountAmount: z.coerce.number().nonnegative().optional(),
  taxRate: z.coerce.number().min(0).max(1).optional(),
});

export const createQuotationSchema = z.object({
  customerId: z.string().uuid(),
  issueDate: z.string().min(10),
  validUntil: z.string().min(10),
  reference: z.string().max(120).optional().nullable(),
  notes: z.string().optional().nullable(),
  terms: z.string().optional().nullable(),
  vatRate: z.coerce.number().min(0).max(1).optional(),
  lines: z.array(documentLineSchema).min(1, "المستند يحتاج صنفًا واحدًا على الأقل"),
});

export const createSalesOrderSchema = z.object({
  customerId: z.string().uuid(),
  quotationId: z.string().uuid().optional().nullable(),
  orderDate: z.string().min(10),
  deliveryDate: z.string().min(10).optional().nullable(),
  paymentMethod: z.enum(["CASH", "CARD", "BANK_TRANSFER", "APPLE_PAY", "OTHER"]).optional(),
  notes: z.string().optional().nullable(),
  vatRate: z.coerce.number().min(0).max(1).optional(),
  lines: z.array(documentLineSchema).min(1, "المستند يحتاج صنفًا واحدًا على الأقل"),
});

export const documentStatusSchema = z.object({
  status: z.enum([
    "DRAFT", "SENT", "ACCEPTED", "REJECTED", "EXPIRED", "CONVERTED", "CANCELLED",
    "CONFIRMED", "PARTIALLY_INVOICED", "INVOICED", "DELIVERED",
  ]),
});
