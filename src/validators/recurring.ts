import { z } from "zod";

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "التاريخ يجب بصيغة YYYY-MM-DD");

export function parseIsoDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

export function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export const recurringFrequencySchema = z.enum(["WEEKLY", "MONTHLY", "QUARTERLY", "YEARLY"]);

export const recurringLineSchema = z.object({
  productId: z.string().uuid().optional().nullable(),
  name: z.string().min(1, "اسم الصنف مطلوب").max(200),
  code: z.string().max(80).optional().nullable(),
  barcode: z.string().max(80).optional().nullable(),
  quantity: z.coerce.number().finite().positive("الكمية يجب أن تكون أكبر من صفر"),
  unitPrice: z.coerce.number().finite().nonnegative(),
  discountAmount: z.coerce.number().finite().nonnegative().optional(),
  taxRate: z.coerce.number().finite().min(0).max(1).optional(),
});

const recurringTemplateBase = z.object({
  name: z.string().min(2, "اسم القالب مطلوب").max(120),
  customerId: z.string().uuid(),
  type: z.enum(["SIMPLIFIED", "STANDARD"]),
  paymentMethod: z.enum(["CASH", "CARD", "BANK_TRANSFER", "APPLE_PAY", "OTHER"]),
  frequency: recurringFrequencySchema,
  intervalCount: z.number().int().min(1).max(12).default(1),
  nextIssueDate: dateString,
  endDate: dateString.optional().nullable(),
  maxOccurrences: z.number().int().min(1).max(240).optional().nullable(),
  pricesIncludeVat: z.boolean().optional().default(false),
  notes: z.string().max(500).optional().nullable(),
  lines: z.array(recurringLineSchema).min(1, "القالب يحتاج صنفًا واحدًا على الأقل").max(200),
  idempotencyKey: z.string().min(8).max(120).optional(),
});

/** قالب جديد أو استبدال كامل لقالب موجود؛ التعديل يُبطل الاعتماد السابق دائمًا. */
export const recurringTemplateSchema = recurringTemplateBase.superRefine((data, ctx) => {
  const next = parseIsoDate(data.nextIssueDate);
  const end = parseIsoDate(data.endDate);
  const today = new Date(Date.UTC(
    new Date().getUTCFullYear(),
    new Date().getUTCMonth(),
    new Date().getUTCDate(),
  ));
  if (!next) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["nextIssueDate"], message: "تاريخ الاستحقاق غير صالح" });
  } else if (next.getTime() < today.getTime()) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["nextIssueDate"], message: "لا يمكن إنشاء قالب بتاريخ استحقاق ماضٍ" });
  }
  if (data.endDate && !end) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["endDate"], message: "تاريخ النهاية غير صالح" });
  } else if (next && end && end.getTime() < next.getTime()) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["endDate"], message: "تاريخ النهاية قبل أول استحقاق" });
  }
  data.lines.forEach((line, index) => {
    if ((line.discountAmount ?? 0) > line.quantity * line.unitPrice) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["lines", index, "discountAmount"],
        message: "الخصم لا يتجاوز قيمة الصنف",
      });
    }
  });
});

export const createRecurringTemplateSchema = recurringTemplateSchema;
export const updateRecurringTemplateSchema = recurringTemplateSchema;

/** موعد الإصدار يُحسم من القالب على الخادم؛ العميل لا يختار تاريخًا عشوائيًا. */
export const requestRecurringRunSchema = z.object({
  idempotencyKey: z.string().min(8).max(120).optional(),
});

export const rejectRecurringRunSchema = z.object({
  reason: z.string().min(1, "سبب الرفض مطلوب").max(300),
  idempotencyKey: z.string().min(8).max(120).optional(),
});

export const recurringTemplateActionSchema = z.object({
  reason: z.string().max(300).optional().nullable(),
  idempotencyKey: z.string().min(8).max(120).optional(),
});

export type RecurringTemplateInput = z.infer<typeof recurringTemplateSchema>;

/** تحويل النص إلى تاريخ UTC بعد نجاح التحقق؛ لا تُقبل تواريخ مُparsَسة محلياً. */
export function parsedRecurringTemplateInput(data: RecurringTemplateInput) {
  return {
    name: data.name,
    customerId: data.customerId,
    type: data.type,
    paymentMethod: data.paymentMethod,
    frequency: data.frequency,
    intervalCount: data.intervalCount,
    nextIssueDate: parseIsoDate(data.nextIssueDate)!,
    endDate: parseIsoDate(data.endDate),
    maxOccurrences: data.maxOccurrences ?? null,
    pricesIncludeVat: data.pricesIncludeVat ?? false,
    notes: data.notes ?? null,
    lines: data.lines,
  };
}
