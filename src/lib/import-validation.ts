/** تنبيه يظهر عند رفع PDF: الاستيراد يبقى متاحاً لكن دقة الاستخراج ليست مضمونة. */
export const PDF_IMPORT_APOLOGY =
  "نعتذر: استخراج البيانات من PDF قد يكون غير دقيق بسبب ترتيب النص العربي. راجع النتائج قبل الحفظ، ولأفضل دقة استخدم Excel أو CSV من القالب.";

/** صفوف المعاينة التي يمكن حفظها بأمان؛ الباقي يُتخطى ويُبلَّغ عنه بدل تعطيل الاستيراد كله. */
export type ImportPreviewRow = {
  name: string;
  salePrice: number | null;
  quantity: number;
};

export function isImportRowValid(row: ImportPreviewRow): boolean {
  return Boolean(row.name.trim()) && row.salePrice != null && row.salePrice >= 0 && row.quantity >= 0;
}

export function splitImportRows<T extends ImportPreviewRow>(rows: readonly T[]): {
  valid: T[];
  invalid: T[];
} {
  const valid: T[] = [];
  const invalid: T[] = [];
  for (const row of rows) (isImportRowValid(row) ? valid : invalid).push(row);
  return { valid, invalid };
}
