/** حدود مشتركة لاستيراد قوائم كبيرة، تُستخدم في الرفع والمعاينة والحفظ. */

/** 50 ميجابايت تكفي لعشرات الآلاف من الصفوف مع تنسيق Excel. */
export const IMPORT_MAX_BYTES = 50 * 1024 * 1024;

/** سقف آمن أعلى من 20 ألف صنف، مع هامش للنمو. */
export const IMPORT_MAX_ROWS = 50_000;

/** هامش فوق سقف الصفوف لصف العناوين والأسطر الفارغة. */
export const IMPORT_MATRIX_ROWS = IMPORT_MAX_ROWS + 100;

/** حجم الدفعة الواحدة في الحفظ؛ كل دفعة داخل معاملة مستقلة. */
export const IMPORT_COMMIT_CHUNK = 1_000;

/** مهلة مضبوطة صراحةً لأن الدفعة قد تحتوي آلاف العمليات. */
export const IMPORT_TX_TIMEOUT_MS = 180_000;
export const IMPORT_TX_MAX_WAIT_MS = 10_000;

/** عدد الصفوف المعروضة في صفحة المعاينة لتجنّب تجميد المتصفح. */
export const IMPORT_PREVIEW_PAGE_SIZE = 100;

/** حجم دفعة الاستعلام الواحد عند البحث عن أصناف موجودة. */
export const IMPORT_LOOKUP_CHUNK = 5_000;
