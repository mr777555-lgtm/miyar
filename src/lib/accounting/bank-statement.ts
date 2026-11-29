/**
 * تحليل كشف البنك واقتراح المطابقة — منطق نقي بلا قاعدة بيانات.
 * المطابقة النهائية تتطلب تأكيداً بشرياً؛ هذا الملف يقترح فقط ولا يُقيّد شيئاً.
 */

export const BANK_IMPORT_LIMITS = {
  maxBytes: 5 * 1024 * 1024,
  maxRows: 50_000,
  maxCell: 500,
  maxColumns: 32,
  matchToleranceDays: 3,
  maxSuggestions: 5,
} as const;

export type BankRowInput = {
  lineNumber: number;
  bookingDate: string;
  description: string;
  /// موجب للوارد سالب للصادر بمال حساب البنك
  amount: number;
  reference: string | null;
  currency: string;
};

export type BankParseResult = {
  rows: BankRowInput[];
  errors: { line: number; message: string }[];
  warnings: string[];
  header: string[];
};

const ALIASES: Record<string, readonly string[]> = {
  date: ["تاريخ", "التاريخ", "تاريخ العملية", "تاريخ القيد", "date", "booking date", "posting date", "value date"],
  description: ["بيان", "البيان", "وصف", "الوصف", "وصف العملية", "تفاصيل", "description", "details", "narrative", "particulars"],
  amount: ["مبلغ", "المبلغ", "قيمة", "القيمة", "amount", "value"],
  debit: ["مدين", "المدين", "سحب", "صادر", "debit", "withdrawal", "out"],
  credit: ["دائن", "الدائن", "إيداع", "وارد", "credit", "deposit", "in"],
  reference: ["مرجع", "المرجع", "رقم العملية", "رقم المرجع", "reference", "ref", "transaction id"],
  currency: ["عملة", "العملة", "currency", "ccy"],
};

const ARABIC_DIGITS: Record<string, string> = {
  "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4",
  "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
  "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4",
  "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9",
};

function normalizeCell(value: string): string {
  return value.replace(/^\uFEFF/, "").replace(/[\u064B-\u065F]/g, "").trim();
}

function latinize(value: string): string {
  return value.replace(/[٠-٩۰-۹]/g, (digit) => ARABIC_DIGITS[digit] ?? digit);
}

function fold(value: string): string {
  return latinize(normalizeCell(value)).toLowerCase().replace(/[\s_]+/g, " ").trim();
}

function matchHeader(cell: string): keyof typeof ALIASES | null {
  const key = fold(cell);
  for (const [field, names] of Object.entries(ALIASES)) {
    if (names.some((name) => fold(name) === key)) return field as keyof typeof ALIASES;
  }
  return null;
}

export function csvToMatrix(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "");
  const first = clean.split(/\r?\n/).find((line) => line.trim()) ?? "";
  const delimiter = (first.match(/[\t;]/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0)
    ? (first.includes("\t") ? "\t" : ";")
    : ",";
  const matrix: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === '"') {
      if (quoted && clean[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (ch === delimiter && !quoted) {
      row.push(normalizeCell(cell)); cell = "";
    } else if ((ch === "\n" || ch === "\r") && !quoted) {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(normalizeCell(cell)); cell = "";
      if (row.some(Boolean)) matrix.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  if (cell || row.length) {
    row.push(normalizeCell(cell));
    if (row.some(Boolean)) matrix.push(row);
  }
  return matrix;
}

/** يتحمل الفواصل العربية والآلاف والعملات والقيود بين قوسين، ولا يحول عملة إلى أخرى. */
export function parseBankAmount(raw: string): number | null {
  let value = latinize(normalizeCell(raw))
    .replace(/٬/g, ",")
    .replace(/٫/g, ".")
    .replace(/ر\.?\s*س|ريال|سعودي|sar|sr|usd|\$|€|£/gi, "")
    .replace(/\s| /g, "");
  if (!value) return null;
  let negative = false;
  if (/^\(.*\)$/.test(value)) { negative = true; value = value.slice(1, -1); }
  if (value.endsWith("-")) { negative = true; value = value.slice(0, -1); }
  if (value.startsWith("-")) { negative = true; value = value.slice(1); }
  if (value.startsWith("+")) value = value.slice(1);
  if (value.includes(",") && value.includes(".")) {
    value = value.lastIndexOf(",") > value.lastIndexOf(".")
      ? value.replace(/\./g, "").replace(",", ".")
      : value.replace(/,/g, "");
  } else if ((value.match(/,/g) ?? []).length === 1) {
    const parts = value.split(",");
    value = parts[1].length === 3 && parts[0].length <= 3 ? parts.join("") : parts.join(".");
  } else if ((value.match(/\./g) ?? []).length > 1) {
    value = value.replace(/\./g, "");
  }
  if (!/^\d+(\.\d{1,4})?$/.test(value)) return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? (negative ? -amount : amount) : null;
}

/** يقبل YYYY-MM-DD وDD/MM/YYYY وDD-MM-YYYY وYYYY/MM/DD، وي تحقق من اليوم الفعلي. */
export function parseBankDate(raw: string): string | null {
  const value = latinize(normalizeCell(raw));
  const parts = value.match(/^(\d{1,4})[\/\-.](\d{1,2})[\/\-.](\d{1,4})$/);
  if (!parts) return null;
  const a = Number(parts[1]);
  const b = Number(parts[2]);
  const c = Number(parts[3]);
  const year = parts[1].length === 4 ? a : c;
  const month = b;
  const day = parts[1].length === 4 ? c : a;
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

export function parseBankStatementCsv(text: string): BankParseResult {
  const matrix = csvToMatrix(text);
  const errors: BankParseResult["errors"] = [];
  const warnings: string[] = [];
  if (matrix.length === 0) {
    return { rows: [], errors: [{ line: 1, message: "الملف فارغ" }], warnings, header: [] };
  }

  let headerIndex = -1;
  let columns: (keyof typeof ALIASES | null)[] = [];
  for (let index = 0; index < Math.min(15, matrix.length); index++) {
    const candidate = matrix[index].map(matchHeader);
    const found = new Set(candidate.filter(Boolean));
    if (found.has("date") && (found.has("amount") || (found.has("debit") && found.has("credit"))) && found.has("description")) {
      headerIndex = index;
      columns = candidate;
      break;
    }
  }
  if (headerIndex < 0) {
    return {
      rows: [], header: [], warnings,
      errors: [{ line: 1, message: "لم يُعثر على أعمدة التاريخ والبيان والمبلغ (أو مدين/دائن)" }],
    };
  }
  if (matrix[headerIndex].length > BANK_IMPORT_LIMITS.maxColumns) {
    return { rows: [], header: matrix[headerIndex], warnings, errors: [{ line: headerIndex + 1, message: "عدد الأعمدة يتجاوز الحد" }] };
  }
  if (headerIndex > 0) warnings.push(`تُخطّى ${headerIndex} سطراً قبل صف العناوين`);

  const at = (field: keyof typeof ALIASES) => columns.indexOf(field);
  const dateCol = at("date");
  const descCol = at("description");
  const amountCol = at("amount");
  const debitCol = at("debit");
  const creditCol = at("credit");
  const refCol = at("reference");
  const currencyCol = at("currency");
  const rows: BankRowInput[] = [];

  for (let index = headerIndex + 1; index < matrix.length; index++) {
    const lineNumber = rows.length + 1;
    if (lineNumber > BANK_IMPORT_LIMITS.maxRows) {
      warnings.push(`تُخطّى الصفوف بعد ${BANK_IMPORT_LIMITS.maxRows}`);
      break;
    }
    const cells = matrix[index];
    const get = (col: number) => (col >= 0 ? cells[col] ?? "" : "");
    if (Object.values(cells).some((cell) => cell.length > BANK_IMPORT_LIMITS.maxCell)) {
      errors.push({ line: index + 1, message: "خلية تتجاوز 500 حرف" });
      continue;
    }
    const bookingDate = parseBankDate(get(dateCol));
    const description = normalizeCell(get(descCol)).slice(0, 500);
    let amount = amountCol >= 0 ? parseBankAmount(get(amountCol)) : null;
    if (amountCol < 0) {
      const debit = parseBankAmount(get(debitCol)) ?? 0;
      const credit = parseBankAmount(get(creditCol)) ?? 0;
      amount = Math.abs(debit) - Math.abs(credit);
    }
    if (!bookingDate) { errors.push({ line: index + 1, message: "تاريخ السطر غير صالح" }); continue; }
    if (!description) { errors.push({ line: index + 1, message: "بيان السطر مطلوب" }); continue; }
    if (amount == null || !Number.isFinite(amount)) { errors.push({ line: index + 1, message: "مبلغ السطر غير صالح" }); continue; }
    const currency = (normalizeCell(get(currencyCol)) || "SAR").toUpperCase().slice(0, 3);
    if (currency !== "SAR") warnings.push(`السطر ${index + 1} بعملة ${currency}: يُحفظ للعلم دون تحويل`);
    rows.push({
      lineNumber,
      bookingDate,
      description,
      amount,
      reference: normalizeCell(get(refCol)).slice(0, 120) || null,
      currency,
    });
  }
  if (rows.length === 0 && errors.length === 0) errors.push({ line: headerIndex + 2, message: "لا توجد صفوف بيانات" });
  return { rows, errors, warnings, header: matrix[headerIndex] };
}

export type MatchableVoucher = {
  id: string;
  number: string;
  date: string;
  partyName: string;
  reference: string | null;
  /// موجب للقبض (وارد) سالب للصرف (صادر) من وجهة حساب البنك
  signedAmount: number;
};

export type MatchSuggestion = {
  voucherId: string;
  voucherNumber: string;
  date: string;
  partyName: string;
  score: number;
  reasons: string[];
};

/** مقترحات فقط؛ المبلغ يجب أن يتطابق تماماً والتاريخ داخل نافذة قصيرة. */
export function suggestMatches(
  line: Pick<BankRowInput, "amount" | "bookingDate" | "description" | "reference">,
  vouchers: readonly MatchableVoucher[],
  toleranceDays: number = BANK_IMPORT_LIMITS.matchToleranceDays,
): MatchSuggestion[] {
  const lineDate = Date.parse(`${line.bookingDate}T00:00:00Z`);
  if (!Number.isFinite(lineDate)) return [];
  return vouchers
    .filter((voucher) => Math.abs(voucher.signedAmount - line.amount) < 0.005)
    .map((voucher) => {
      const days = Math.abs(Date.parse(`${voucher.date}T00:00:00Z`) - lineDate) / 86_400_000;
      if (!Number.isFinite(days) || days > toleranceDays) return null;
      const reasons: string[] = ["تطابق المبلغ"];
      let score = 2;
      if (days === 0) { score += 4; reasons.push("نفس التاريخ"); }
      else if (days === 1) { score += 3; reasons.push("فرق يوم"); }
      else { score += 1; reasons.push(`فرق ${days} أيام`); }
      if (line.reference && voucher.reference && line.reference === voucher.reference) {
        score += 3; reasons.push("تطابق المرجع");
      }
      if (voucher.number && line.description.includes(voucher.number)) {
        score += 2; reasons.push("رقم السند في البيان");
      }
      if (voucher.partyName && line.description.includes(voucher.partyName)) {
        score += 1; reasons.push("اسم الطرف في البيان");
      }
      return { voucherId: voucher.id, voucherNumber: voucher.number, date: voucher.date, partyName: voucher.partyName, score, reasons };
    })
    .filter((value): value is MatchSuggestion => value !== null)
    .sort((a, b) => b.score - a.score || a.voucherNumber.localeCompare(b.voucherNumber))
    .slice(0, BANK_IMPORT_LIMITS.maxSuggestions);
}

export type ReconciliationTotals = {
  inflow: number;
  outflow: number;
  net: number;
  matched: number;
  unmatched: number;
  ignored: number;
  unmatchedNet: number;
};

export function reconciliationTotals(
  lines: readonly { amount: unknown; status: string }[],
): ReconciliationTotals {
  const totals: ReconciliationTotals = {
    inflow: 0, outflow: 0, net: 0, matched: 0, unmatched: 0, ignored: 0, unmatchedNet: 0,
  };
  for (const line of lines) {
    const amount = Number(line.amount);
    if (!Number.isFinite(amount)) continue;
    if (amount > 0) totals.inflow += amount;
    else totals.outflow += Math.abs(amount);
    totals.net += amount;
    if (line.status === "MATCHED") totals.matched++;
    else if (line.status === "IGNORED") totals.ignored++;
    else { totals.unmatched++; totals.unmatchedNet += amount; }
  }
  const round = (value: number) => Math.round(value * 100) / 100;
  totals.inflow = round(totals.inflow);
  totals.outflow = round(totals.outflow);
  totals.net = round(totals.net);
  totals.unmatchedNet = round(totals.unmatchedNet);
  return totals;
}
