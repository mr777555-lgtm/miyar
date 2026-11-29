import type { RecurringFrequency } from "@prisma/client";
import { HttpError } from "./errors";

const DAY_MS = 24 * 60 * 60 * 1000;

/** يضيف أشهراً مع تثبيت اليوم على آخر يوم من الشهر القصير (31 → 28/30). */
export function addMonthsClamped(date: Date, months: number): Date {
  const day = date.getUTCDate();
  const first = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(day, lastDay));
  return first;
}

/** الموعد التالي يُحسب من الموعد المقرر لا من تاريخ التنفيذ الفعلي، لمنع الانحراف. */
export function nextOccurrence(from: Date, frequency: RecurringFrequency, interval: number): Date {
  switch (frequency) {
    case "WEEKLY":
      return new Date(from.getTime() + 7 * interval * DAY_MS);
    case "MONTHLY":
      return addMonthsClamped(from, interval);
    case "QUARTERLY":
      return addMonthsClamped(from, 3 * interval);
    case "YEARLY":
      return addMonthsClamped(from, 12 * interval);
  }
}

export function todayUtc(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function isRecurringDue(
  nextIssueDate: Date,
  endDate: Date | null | undefined,
  today: Date = todayUtc(),
): boolean {
  return (
    nextIssueDate.getTime() <= today.getTime() &&
    (!endDate || nextIssueDate.getTime() <= endDate.getTime())
  );
}

export function isRecurringLimitReached(
  occurrences: number,
  maxOccurrences: number | null | undefined,
): boolean {
  return maxOccurrences != null && occurrences >= maxOccurrences;
}

/**
 * فصل المهام: من أنشأ القالب/طلب الإصدار لا يعتمده بنفسه، إلا المتحكم وحده
 * كاستثناء مقصود للنشر المحلي أحادي المستخدم. يظل الاعتماد حدثاً مسجلاً دائماً.
 */
export function assertDistinctApprover(
  creatorId: string,
  approverId: string,
  isPlatformAdmin: boolean | undefined,
): void {
  if (creatorId === approverId && !isPlatformAdmin) {
    throw new HttpError(403, "RECURRING_SEPARATION_OF_DUTIES", "RECURRING_SEPARATION_OF_DUTIES");
  }
}

type Decimalish = unknown;

function number(value: Decimalish): number {
  return Number(value);
}

function dateString(value: Date | null | undefined): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

export type RecurringLineRow = {
  id: string;
  lineNumber: number;
  productId: string | null;
  name: string;
  code: string | null;
  barcode: string | null;
  quantity: Decimalish;
  unitPrice: Decimalish;
  discountAmount: Decimalish;
  taxRate: Decimalish;
};

export type RecurringRunRow = {
  id: string;
  templateId: string;
  invoiceId: string | null;
  scheduledFor: Date;
  status: string;
  rejectionReason: string | null;
  approvedAt: Date | null;
  createdAt: Date;
  invoice?: { invoiceNumber: string } | null;
  requestedBy?: { name: string } | null;
  approvedBy?: { name: string } | null;
};

export type RecurringTemplateRow = {
  id: string;
  tenantId: string;
  branchId: string;
  customerId: string;
  name: string;
  type: string;
  paymentMethod: string;
  frequency: RecurringFrequency;
  intervalCount: number;
  nextIssueDate: Date;
  endDate: Date | null;
  maxOccurrences: number | null;
  occurrences: number;
  status: string;
  approvalStatus: string;
  approvedById: string | null;
  approvedAt: Date | null;
  rejectionReason: string | null;
  pricesIncludeVat: boolean;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
  lines: RecurringLineRow[];
  runs?: RecurringRunRow[];
  customer?: { name: string; nameAr: string | null } | null;
  createdBy?: { name: string } | null;
  approvedBy?: { name: string } | null;
};

export function serializeRecurringRun(run: RecurringRunRow) {
  return {
    id: run.id,
    templateId: run.templateId,
    invoiceId: run.invoiceId,
    invoiceNumber: run.invoice?.invoiceNumber ?? null,
    scheduledFor: dateString(run.scheduledFor),
    status: run.status,
    rejectionReason: run.rejectionReason,
    approvedAt: run.approvedAt ? run.approvedAt.toISOString() : null,
    requestedBy: run.requestedBy?.name ?? null,
    approvedBy: run.approvedBy?.name ?? null,
    createdAt: run.createdAt.toISOString(),
  };
}

export function serializeRecurringTemplate(template: RecurringTemplateRow, today = todayUtc()) {
  return {
    id: template.id,
    tenantId: template.tenantId,
    branchId: template.branchId,
    customerId: template.customerId,
    customerName: template.customer?.nameAr || template.customer?.name || "—",
    name: template.name,
    type: template.type,
    paymentMethod: template.paymentMethod,
    frequency: template.frequency,
    intervalCount: template.intervalCount,
    nextIssueDate: dateString(template.nextIssueDate),
    endDate: dateString(template.endDate),
    maxOccurrences: template.maxOccurrences,
    occurrences: template.occurrences,
    status: template.status,
    approvalStatus: template.approvalStatus,
    approvedBy: template.approvedBy?.name ?? null,
    approvedAt: template.approvedAt ? template.approvedAt.toISOString() : null,
    rejectionReason: template.rejectionReason,
    pricesIncludeVat: template.pricesIncludeVat,
    notes: template.notes,
    due:
      template.status === "ACTIVE" &&
      template.approvalStatus === "APPROVED" &&
      isRecurringDue(template.nextIssueDate, template.endDate, today) &&
      !isRecurringLimitReached(template.occurrences, template.maxOccurrences),
    createdBy: template.createdBy?.name ?? null,
    createdAt: template.createdAt.toISOString(),
    updatedAt: template.updatedAt.toISOString(),
    lines: template.lines.map((line) => ({
      id: line.id,
      lineNumber: line.lineNumber,
      productId: line.productId,
      name: line.name,
      code: line.code,
      quantity: number(line.quantity),
      unitPrice: number(line.unitPrice),
      discountAmount: number(line.discountAmount),
      taxRate: number(line.taxRate),
    })),
    runs: (template.runs ?? []).map(serializeRecurringRun),
  };
}
