/**
 * محرك استيراد الأصناف والمخزون من Excel / CSV / PDF.
 * يستخدم في مسارات API فقط (تحميل الملف وتحليله قبل الحفظ).
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ExcelJS from "exceljs";
import { PDFParse } from "pdf-parse";
import { IMPORT_MATRIX_ROWS } from "@/lib/import-limits";

export type FieldKey =
  | "name" | "nameAr" | "sku" | "barcode" | "salePrice" | "purchasePrice"
  | "vatRate" | "unit" | "quantity" | "reorderLevel" | "category" | "branch" | "description";

export type ProductUnit = "PIECE" | "BOX" | "KG" | "LITER" | "METER" | "SERVICE" | "OTHER";

/** حدود آمنة لمنع ملفات Excel/PDF المصمّمة لإغراق الذاكرة أو قاعدة البيانات */
const MAX_CELL_CHARS = 500;
const MAX_COLUMNS = 64;
const MAX_MATRIX_ROWS = IMPORT_MATRIX_ROWS;

export type ParsedRow = {
  sourceRow: number;
  name: string;
  nameAr: string;
  sku: string;
  barcode: string;
  salePrice: number | null;
  purchasePrice: number | null;
  vatRate: number;
  unit: ProductUnit;
  quantity: number;
  reorderLevel: number;
  category: string;
  branch: string;
  description: string;
  raw: string;
  issues: string[];
  existing?: boolean;
};

export type ParsedFile = {
  source: "excel" | "csv" | "pdf";
  sheet?: string;
  headers: string[];
  rows: ParsedRow[];
  warnings: string[];
};

/** مرادفات الأعمدة بالعربية والإنجليزية */
const ALIASES: Record<FieldKey, string[]> = {
  name: ["name", "product", "productname", "item", "itemname", "الاسم", "اسم المنتج", "اسم الصنف", "الصنف", "المنتج", "المادة", "البند"],
  nameAr: ["namear", "arabicname", "namearabic", "الاسم بالعربية", "الاسم العربي", "اسم عربي", "عربي"],
  sku: ["sku", "code", "itemcode", "productcode", "partno", "رمز", "رمز المنتج", "رمز الصنف", "كود", "كود الصنف", "رقم الصنف", "رقم المنتج"],
  barcode: ["barcode", "barcode", "ean", "upc", "الباركود", "باركود", "الرمز"],
  salePrice: ["saleprice", "price", "unitprice", "sellprice", "sellingprice", "سعر البيع", "السعر", "سعر", "سعر الوحدة", "سعر القطعة", "سعر المبيع"],
  purchasePrice: ["purchaseprice", "cost", "costprice", "buyprice", "buyingprice", "سعر الشراء", "التكلفة", "سعر التكلفة", "سعر الجملة"],
  vatRate: ["vat", "vatrate", "tax", "taxrate", "ضريبة", "نسبة الضريبة", "الضريبة"],
  unit: ["unit", "uom", "measureunit", "الوحدة", "وحدة", "وحدة القياس"],
  quantity: ["qty", "quantity", "stock", "balance", "onhand", "available", "الكمية", "المخزون", "الرصيد", "المتوفر", "الكمية المتوفرة"],
  reorderLevel: ["reorderlevel", "reorder", "minstock", "minqty", "مستوى إعادة الطلب", "الحد الأدنى", "الحد الادنى", "نقطة إعادة الطلب"],
  category: ["category", "group", "القسم", "الفئة", "التصنيف", "المجموعة"],
  branch: ["branch", "warehouse", "site", "الفرع", "المخزن", "المستودع"],
  description: ["description", "notes", "detail", "الوصف", "ملاحظات", "تفاصيل"],
};

const HEADER_NORMALIZE = /[\u064B-\u065F\u0670\u0640\u0660-\u0669\u06F0-\u06F9]/g;

/** NFKC يحوّل أشكال العرض العربية (ﻣﻀﺨﺔ) إلى الحروف المعيارية (مضخة). */
function normalizeText(value: unknown): string {
  return String(value ?? "").normalize("NFKC").trim();
}

function normalizeHeader(value: unknown): string {
  return normalizeText(value)
    .toLowerCase()
    .replace(HEADER_NORMALIZE, "")
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, "")
    .trim();
}

const ALIAS_LOOKUP = new Map<string, FieldKey>();
for (const [field, names] of Object.entries(ALIASES) as [FieldKey, string[]][]) {
  for (const name of names) ALIAS_LOOKUP.set(normalizeHeader(name), field);
}

function fieldFor(value: unknown): FieldKey | null {
  const key = normalizeHeader(value);
  if (!key) return null;
  return ALIAS_LOOKUP.get(key) ?? null;
}

/** تحويل رقم عربي/إنجليزي مع فواصل ورموز عملة إلى عدد */
function toNumber(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  let s = normalizeText(value);
  if (!s) return null;
  s = s
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .replace(/\u066B/g, ".")
    .replace(/\u066C/g, ",")
    .replace(/ر\.?س|ريال|سعودي|SAR|S\.R|SR|\$|€/gi, "")
    .replace(/[\u00A0\u200E\u200F\u202A-\u202E\u2066-\u2069\s]/g, "");
  if (!s) return null;
  const hasComma = s.includes(",");
  const hasDot = s.includes(".");
  if (hasComma && hasDot) {
    // صيغة أوروبية: 1.234,56 → النقطة آلاف والفاصلة عشرية
    if (/,\d{1,2}$/.test(s) && /\.\d{3}(?=\D|$)/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
  } else if (hasComma) {
    // فاصلة يتبعها 3 أرقام = فاصل آلاف (4,600 = 4600) وإلا فاصل عشري (3,5 = 3.5)
    s = /,\d{3}(?=\D|$)/.test(s) ? s.replace(/,/g, "") : s.replace(",", ".");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function toVatRate(value: unknown): number {
  const n = toNumber(value);
  if (n == null || n < 0) return 0.15;
  return n > 1 ? Math.min(n / 100, 1) : n;
}

function toUnit(value: unknown): ProductUnit {
  const s = normalizeHeader(value);
  if (!s) return "PIECE";
  if (/piece|pcs|each|قطعة|حبة|وحدة|عدد/.test(s)) return "PIECE";
  if (/box|carton|pack|علبة|كرتون|كيس|صندوق/.test(s)) return "BOX";
  if (/^kg|kilogram|كيلو|كجم/.test(s)) return "KG";
  if (/liter|litre|ltr|لتر/.test(s)) return "LITER";
  if (/meter|metre|متر/.test(s)) return "METER";
  if (/service|خدمة/.test(s)) return "SERVICE";
  return "OTHER";
}

function cellText(value: unknown): string {
  if (value == null) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "object" && "richText" in (value as Record<string, unknown>)) {
    return normalizeText((value as { text?: string }).text ?? "");
  }
  return normalizeText(value).slice(0, MAX_CELL_CHARS);
}

function isTotalRow(cells: string[]): boolean {
  const first = normalizeHeader(cells.find(Boolean) ?? "");
  return /^(total|sum|grandtotal|الاجمالي|الإجمالي|المجموع|الكل|ال总数)$/.test(first);
}

function findHeader(matrix: string[][]): { index: number; columns: (FieldKey | null)[] } | null {
  let best: { index: number; columns: (FieldKey | null)[]; score: number } | null = null;
  for (let i = 0; i < Math.min(matrix.length, 15); i++) {
    const columns = matrix[i].map(fieldFor);
    const found = columns.filter(Boolean).length;
    const hasIdentity = columns.some((c) => c === "name" || c === "nameAr" || c === "sku" || c === "barcode");
    const hasValue = columns.some((c) => c === "salePrice" || c === "quantity" || c === "purchasePrice");
    if (hasIdentity && hasValue && (!best || found > best.score)) best = { index: i, columns, score: found };
  }
  return best ? { index: best.index, columns: best.columns } : null;
}

function rowsFromMatrix(matrix: string[][], warnings: string[]): ParsedRow[] {
  const header = findHeader(matrix);
  if (!header) {
    warnings.push("لم يتم التعرف على صف العناوين. استخدم القالب لضمان الأعمدة الصحيحة.");
    return [];
  }
  const rows: ParsedRow[] = [];
  if (matrix.length > MAX_MATRIX_ROWS) {
    warnings.push(`الملف يحتوي ${matrix.length} سطرًا؛ ستُقرأ أول ${MAX_MATRIX_ROWS} سطرًا فقط.`);
  }
  for (let i = header.index + 1; i < Math.min(matrix.length, MAX_MATRIX_ROWS); i++) {
    const cells = matrix[i].slice(0, MAX_COLUMNS);
    if (!cells.some((c) => c.trim())) continue;
    if (isTotalRow(cells)) continue;
    const get = (field: FieldKey) => {
      const idx = header.columns.indexOf(field);
      return idx >= 0 ? (cells[idx] ?? "").trim() : "";
    };
    const name = get("name");
    const nameAr = get("nameAr");
    const sku = get("sku");
    const barcode = get("barcode");
    const display = nameAr || name || sku || barcode;
    if (!display) continue;

    const salePrice = toNumber(get("salePrice") || get("purchasePrice"));
    const purchaseRaw = get("purchasePrice");
    const purchasePrice = purchaseRaw ? toNumber(purchaseRaw) : null;
    const quantityRaw = get("quantity");
    const quantity = quantityRaw ? (toNumber(quantityRaw) ?? 0) : 0;
    const issues: string[] = [];
    if (!name && !nameAr) issues.push("الاسم مفقود");
    if (salePrice == null) issues.push("سعر البيع مفقود أو غير صالح");
    if (salePrice != null && salePrice < 0) issues.push("سعر البيع سالب");
    if (quantity < 0) issues.push("الكمية سالبة");

    rows.push({
      sourceRow: i + 1,
      name: name || nameAr || sku,
      nameAr,
      sku,
      barcode,
      salePrice,
      purchasePrice,
      vatRate: toVatRate(get("vatRate") || "15%"),
      unit: toUnit(get("unit")),
      quantity,
      reorderLevel: toNumber(get("reorderLevel")) ?? 0,
      category: get("category"),
      branch: get("branch"),
      description: get("description"),
      raw: cells.join(" | ").slice(0, 1000),
      issues,
    });
  }
  if (!rows.length) warnings.push("لم يتم العثور على صفوف بيانات بعد عنوان الأعمدة.");
  return rows;
}

function csvToMatrix(text: string): string[][] {
  const first = text.split(/\r?\n/).find((l) => l.trim()) ?? "";
  const delimiter = (first.match(/[\t;]/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0)
    ? (first.includes("\t") ? "\t" : ";")
    : ",";
  const matrix: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (ch === delimiter && !quoted) {
      row.push(cell.trim()); cell = "";
    } else if ((ch === "\n" || ch === "\r") && !quoted) {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.trim()); cell = "";
      if (row.some(Boolean)) matrix.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  if (cell || row.length) { row.push(cell.trim()); if (row.some(Boolean)) matrix.push(row); }
  return matrix;
}

/** مسار عامل PDF داخل حزمة Next المجمّعة — يُضبط صراحةً لتجنّب خطأ fake worker */
function pdfWorkerUrl(): string {
  const candidates: string[] = [];
  try {
    candidates.push(path.join(path.dirname(require.resolve("pdf-parse")), "pdf.worker.mjs"));
  } catch {
    // تجاهل — نجرب المسارات النسبية أدناه
  }
  const base = path.join(process.cwd(), "node_modules", "pdf-parse", "dist", "pdf-parse");
  candidates.push(
    path.join(base, "cjs", "pdf.worker.mjs"),
    path.join(base, "esm", "pdf.worker.mjs"),
  );
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error("تعذّر العثور على عامل قراءة PDF");
  return pathToFileURL(found).href;
}

/**
 * يميّز PDF المصوّر: أرقام الصفوف كثيرة لكن لا يوجد نصّ حقيقي مقابلها.
 * ملفات الموردين المصوّرة تُخرج عادةً «Page 1 of 68» لكل صفحة دون بيانات.
 */
export function isScannedPdfText(lines: readonly string[]): boolean {
  const marker = /^(--\s*\d+\s*of\s*\d+\s*--|(page|صفحة)\s*\d+(\s*(of|من)\s*\d+)?)$/i;
  const clean = lines.map((l) => l.trim());
  const markers = clean.filter((l) => marker.test(l)).length;
  if (markers < 3) return false;
  const meaningful = clean.filter((l) => !marker.test(l) && l.replace(/\s/g, "").length >= 8).length;
  return meaningful < markers / 2;
}

async function pdfToMatrix(buffer: Buffer, warnings: string[]): Promise<string[][]> {
  PDFParse.setWorker(pdfWorkerUrl());
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  let text = "";
  try {
    const result = await parser.getText({ cellSeparator: "\t", lineEnforce: true });
    text = result.text ?? "";
  } finally {
    await parser.destroy();
  }
  if (text.replace(/\s/g, "").length < 20) {
    throw new Error("لم يتم العثور على نص قابل للقراءة في ملف PDF (قد يكون ملفاً مصوّراً). استخدم Excel بدلاً منه.");
  }
  warnings.push("تم استخراج البيانات من نص PDF؛ راجع القيم قبل الحفظ.");

  const rawLines = text.split(/\r?\n/)
    .map((l) => normalizeText(l).replace(/\u0000/g, "").replace(/[\u202A-\u202E\u2066-\u2069]/g, "").trim())
    .filter(Boolean);
  const lines = rawLines
    .filter((l) => !/^[-–—\s]*\d+\s*(of|\/)\s*\d+\s*[-–—\s]*$/i.test(l)
      && !/^(page|صفحة)\s*\d+(\s*(of|من)\s*\d+)?\s*$/i.test(l));
  if (isScannedPdfText(rawLines)) {
    throw new Error("ملف PDF مصوّر ولا يحتوي نصاً قابلاً للقراءة. استخدم Excel أو CSV، أو حوّل الملف بـOCR قبل الاستيراد.");
  }
  const matrix: string[][] = [];
  for (const line of lines) {
    const cells = line.split("\t").map((c) => c.trim());
    matrix.push(cells.length >= 2 ? cells : [line]);
  }
  // إن لم يوجد عنوان، حوّل الأسطر إلى أعمدة مُخمّنة
  if (!findHeader(matrix)) return guessProductMatrixFromLines(lines, warnings);
  return matrix;
}

/**
 * تخمين أعمدة PDF الذي بلا صف عناوين.
 * يُصدَّر للاختبار لأن أكثر ملفات الموردين تُخرج نصاً بلا عناوين ثابتة.
 * آخر رقمين في السطر هما الكمية ثم سعر البيع. ما قبلهما جزء من اسم المنتج
 * ولو كان رقماً (5.5 حصان). العملة أو الوحدة بعد الرقم لا تُبطل الصف.
 */
export function guessProductMatrixFromLines(lines: readonly string[], warnings: string[]): string[][] {
  const guessed: string[][] = [["sku", "name", "quantity", "salePrice"]];
  let singleNumberRows = 0;

  for (const line of lines) {
    // \b لا يعمل مع الحروف العربية، لذا نستخدم حدود مسافة/طرف السطر صراحةً.
    if (/(^|\s)(page|صفحة|catalog|list|قائمة)(\s|$)/i.test(line)) continue;
    const tokens = line.split(/\s+/).filter(Boolean);
    const numeric = tokens
      .map((t, i) => ({ i, value: toNumber(t) }))
      .filter((x): x is { i: number; value: number } => x.value != null);
    if (numeric.length === 0) continue;

    const price = numeric[numeric.length - 1];
    const qty = numeric.length >= 2 ? numeric[numeric.length - 2] : null;
    if (!qty) singleNumberRows++;

    const codeIndex = tokens.findIndex((t) => /[A-Za-z]/.test(t) && /\d/.test(t) && toNumber(t) == null);
    const excluded = new Set([codeIndex, price.i, ...(qty ? [qty.i] : [])]);
    const code = codeIndex >= 0 ? tokens[codeIndex] : "";
    // العملة والوحدة تظهر بعد الرقم في كثير من ملفات الموردين، فلا تُضاف للاسم.
    const lastNumericIndex = Math.max(price.i, qty?.i ?? price.i);
    const name = tokens.slice(0, lastNumericIndex + 1).filter((_, i) => !excluded.has(i)).join(" ");
    if (!name && !code) continue;
    guessed.push([code, name, qty ? String(qty.value) : "0", String(price.value)]);
  }

  if (guessed.length <= 1) throw new Error("تعذّر تحليل جدول المنتجات من ملف PDF. استخدم ملف Excel أو القالب.");
  if (singleNumberRows > 0) {
    warnings.push(`${singleNumberRows} صفاً برقم واحد فقط: اعتُبر الرقم سعر بيع والكمية صفر. راجعها قبل الحفظ.`);
  }
  warnings.push("لم يُعثر على صف عناوين في PDF، لذا تم تخمين الأعمدة من الكميات والأسعار.");
  return guessed;
}

export function templateHeaders(): string[] {
  return ["sku", "name", "nameAr", "barcode", "salePrice", "purchasePrice", "vatRate", "unit", "quantity", "reorderLevel", "category", "description"];
}

/** رسائل ثابتة مألوفة من محرك القراءة؛ أي شيء آخر يُستبدل برسالة عامة. */
const KNOWN_PARSE_ERRORS = new Set([
  "ملف Excel لا يحتوي على أوراق عمل.",
  "تعذّر العثور على عامل قراءة PDF",
  "لم يتم العثور على نص قابل للقراءة في ملف PDF (قد يكون ملفاً مصوّراً). استخدم Excel بدلاً منه.",
  "تعذّر تحليل جدول المنتجات من ملف PDF. استخدم ملف Excel أو القالب.",
  "ملف PDF مصوّر ولا يحتوي نصاً قابلاً للقراءة. استخدم Excel أو CSV، أو حوّل الملف بـOCR قبل الاستيراد.",
  "صيغة الملف غير مدعومة. استخدم xlsx أو csv أو pdf (احفظ xls القديم بصيغة xlsx).",
]);

const GENERIC_PARSE_ERROR =
  "تعذّر قراءة الملف. تأكد أنه سليم وغير محمي بكلمة مرور، أو أعد حفظه بصيغة xlsx/csv من القالب.";

/**
 * لا يُعاد نص استثناء مكتبة القراءة إلى المتصفح؛ قد يحمل مسارات أو تفاصيل داخلية.
 * يُسجَّل نوع الاستثناء ورمزه فقط، تماماً كما في apiError.
 */
export function parseImportError(error: unknown): {
  message: string;
  log: { type: string; code?: string };
} {
  const code = error && typeof error === "object" && "code" in error ? (error as { code?: unknown }).code : undefined;
  const log = {
    type: error instanceof Error ? error.name : "unknown",
    ...(typeof code === "string" && code.length <= 64 ? { code } : {}),
  };
  if (error instanceof Error && KNOWN_PARSE_ERRORS.has(error.message)) {
    return { message: error.message, log };
  }
  return { message: GENERIC_PARSE_ERROR, log };
}

export async function parseProductFile(buffer: Buffer, filename: string): Promise<ParsedFile> {
  const warnings: string[] = [];
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  let matrix: string[][] = [];
  let source: ParsedFile["source"];
  let sheet: string | undefined;

  if (ext === "xlsx" || ext === "xlsm") {
    source = "excel";
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
    const ws = workbook.worksheets[0];
    if (!ws) throw new Error("ملف Excel لا يحتوي على أوراق عمل.");
    sheet = ws.name;
    ws.eachRow({ includeEmpty: false }, (row) => {
      const values: unknown[] = Array.isArray(row.values) ? row.values : [];
      matrix.push(values.slice(1, 1 + MAX_COLUMNS).map(cellText));
    });
  } else if (ext === "csv" || ext === "txt") {
    source = "csv";
    matrix = csvToMatrix(buffer.toString("utf8").replace(/^\uFEFF/, ""));
  } else if (ext === "pdf") {
    source = "pdf";
    matrix = await pdfToMatrix(buffer, warnings);
  } else {
    throw new Error("صيغة الملف غير مدعومة. استخدم xlsx أو csv أو pdf (احفظ xls القديم بصيغة xlsx).");
  }

  const rows = rowsFromMatrix(matrix, warnings);
  return {
    source,
    sheet,
    headers: matrix[0]?.slice(0, MAX_COLUMNS).map(String) ?? [],
    rows,
    warnings,
  };
}
