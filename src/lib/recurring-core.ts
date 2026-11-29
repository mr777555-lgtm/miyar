import type { PaymentMethod, Prisma, RecurringFrequency } from "@prisma/client";
import { HttpError } from "./errors";
import {
  assertDistinctApprover,
  isRecurringDue,
  isRecurringLimitReached,
  isoDay,
  nextOccurrence,
  serializeRecurringRun,
  serializeRecurringTemplate,
  todayUtc,
  type RecurringRunRow,
  type RecurringTemplateRow,
} from "./recurring";
import { logTxEvent, type RequestContext } from "./security/audit";
import { issueInvoice, type IssueInvoiceResult } from "./zatca";

export type RecurringActor = {
  id: string;
  tenantId: string;
  branchId: string | null;
  isPlatformAdmin?: boolean;
};

export type RecurringLineInput = {
  productId?: string | null;
  name: string;
  code?: string | null;
  barcode?: string | null;
  quantity: number;
  unitPrice: number;
  discountAmount?: number;
  taxRate?: number;
};

export type RecurringTemplateInput = {
  name: string;
  customerId: string;
  type: "SIMPLIFIED" | "STANDARD";
  paymentMethod: PaymentMethod;
  frequency: RecurringFrequency;
  intervalCount: number;
  nextIssueDate: Date;
  endDate: Date | null;
  maxOccurrences: number | null;
  pricesIncludeVat: boolean;
  notes?: string | null;
  lines: RecurringLineInput[];
};

type Tx = Prisma.TransactionClient;

export const recurringTemplateInclude = {
  lines: { orderBy: { lineNumber: "asc" as const } },
  customer: { select: { name: true, nameAr: true } },
  createdBy: { select: { name: true } },
  approvedBy: { select: { name: true } },
  runs: {
    orderBy: { createdAt: "desc" as const },
    take: 50,
    include: {
      invoice: { select: { invoiceNumber: true } },
      requestedBy: { select: { name: true } },
      approvedBy: { select: { name: true } },
    },
  },
} satisfies Prisma.RecurringInvoiceTemplateInclude;

export const recurringRunInclude = {
  template: { include: recurringTemplateInclude },
  invoice: { select: { invoiceNumber: true } },
  requestedBy: { select: { name: true } },
  approvedBy: { select: { name: true } },
} satisfies Prisma.RecurringInvoiceRunInclude;

async function lockTemplate(tx: Tx, tenantId: string, id: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`recurring-template:${tenantId}:${id}`})::bigint)`;
}

async function lockRun(tx: Tx, tenantId: string, id: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`recurring-run:${tenantId}:${id}`})::bigint)`;
}

async function loadTemplate(tx: Tx, tenantId: string, id: string) {
  const template = await tx.recurringInvoiceTemplate.findFirst({
    where: { id, tenantId },
    include: recurringTemplateInclude,
  });
  if (!template) throw new HttpError(404, "RECURRING_TEMPLATE_NOT_FOUND", "RECURRING_TEMPLATE_NOT_FOUND");
  return template as typeof template & RecurringTemplateRow;
}

async function loadRun(tx: Tx, tenantId: string, id: string) {
  const run = await tx.recurringInvoiceRun.findFirst({
    where: { id, tenantId },
    include: recurringRunInclude,
  });
  if (!run) throw new HttpError(404, "RECURRING_RUN_NOT_FOUND", "RECURRING_RUN_NOT_FOUND");
  return run as typeof run & RecurringRunRow;
}

async function validateTemplateInput(tx: Tx, actor: RecurringActor, input: RecurringTemplateInput) {
  const customer = await tx.customer.findFirst({
    where: { id: input.customerId, tenantId: actor.tenantId, isActive: true },
    select: { id: true, vatNumber: true },
  });
  if (!customer) throw new HttpError(422, "RECURRING_CUSTOMER_INVALID", "RECURRING_CUSTOMER_INVALID");
  if (input.type === "STANDARD" && !customer.vatNumber) {
    throw new HttpError(422, "RECURRING_CUSTOMER_VAT_REQUIRED", "RECURRING_CUSTOMER_VAT_REQUIRED");
  }

  const productIds = [...new Set(input.lines.map((line) => line.productId).filter((v): v is string => Boolean(v)))];
  if (productIds.length) {
    const owned = await tx.product.count({
      where: { tenantId: actor.tenantId, id: { in: productIds }, isActive: true },
    });
    if (owned !== productIds.length) throw new Error("INVALID_REFERENCE");
  }

  const today = todayUtc();
  if (input.nextIssueDate.getTime() < today.getTime()) throw new HttpError(422, "RECURRING_DATE_PAST", "RECURRING_DATE_PAST");
  if (input.endDate && input.endDate.getTime() < input.nextIssueDate.getTime()) {
    throw new HttpError(422, "RECURRING_DATE_RANGE_INVALID", "RECURRING_DATE_RANGE_INVALID");
  }
  if (input.intervalCount < 1 || input.intervalCount > 12) {
    throw new HttpError(422, "RECURRING_INTERVAL_INVALID", "RECURRING_INTERVAL_INVALID");
  }
  if (input.maxOccurrences != null && input.maxOccurrences < 1) {
    throw new HttpError(422, "RECURRING_LIMIT_INVALID", "RECURRING_LIMIT_INVALID");
  }
  for (const line of input.lines) {
    if (!Number.isFinite(line.quantity) || line.quantity <= 0) throw new HttpError(422, "RECURRING_LINE_INVALID", "RECURRING_LINE_INVALID");
    if (!Number.isFinite(line.unitPrice) || line.unitPrice < 0) throw new HttpError(422, "RECURRING_LINE_INVALID", "RECURRING_LINE_INVALID");
    if ((line.discountAmount ?? 0) > line.quantity * line.unitPrice) {
      throw new HttpError(422, "RECURRING_LINE_INVALID", "RECURRING_LINE_INVALID");
    }
  }
  return customer;
}

function lineData(lines: RecurringLineInput[]) {
  return lines.map((line, index) => ({
    lineNumber: index + 1,
    productId: line.productId ?? null,
    name: line.name,
    code: line.code ?? null,
    barcode: line.barcode ?? null,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    discountAmount: line.discountAmount ?? 0,
    taxRate: line.taxRate ?? 0.15,
  }));
}

function auditInput(audit: RequestContext, type: string, tenantId: string, detail: string) {
  return { ...audit, type, severity: "info", source: "recurring", tenantId, detail: detail.slice(0, 200) };
}

/** قالب جديد دائماً في حالة DRAFT/PENDING — لا يمكن إصدار فاتورة قبل اعتماد صريح. */
export async function createRecurringTemplateTx(
  tx: Tx,
  input: RecurringTemplateInput,
  actor: RecurringActor,
  audit: RequestContext,
) {
  const branch = actor.branchId
    ? await tx.branch.findFirst({
        where: { id: actor.branchId, tenantId: actor.tenantId },
        select: { id: true },
      })
    : null;
  if (!branch) throw new HttpError(422, "NO_ACTIVE_BRANCH", "NO_ACTIVE_BRANCH");
  await validateTemplateInput(tx, actor, input);

  const created = await tx.recurringInvoiceTemplate.create({
    data: {
      tenantId: actor.tenantId,
      branchId: branch.id,
      customerId: input.customerId,
      createdById: actor.id,
      name: input.name,
      type: input.type,
      paymentMethod: input.paymentMethod,
      frequency: input.frequency,
      intervalCount: input.intervalCount,
      nextIssueDate: input.nextIssueDate,
      endDate: input.endDate,
      maxOccurrences: input.maxOccurrences,
      pricesIncludeVat: input.pricesIncludeVat,
      notes: input.notes ?? null,
      lines: { create: lineData(input.lines) },
    },
  });
  await logTxEvent(
    tx,
    auditInput(audit, "RECURRING_TEMPLATE_CREATED", actor.tenantId, `قالب ${created.name}`),
  );
  return serializeRecurringTemplate(await loadTemplate(tx, actor.tenantId, created.id));
}

/**
 * التعديل الكامل يُبطل أي اعتماد سابق ويُعيد القالب إلى DRAFT/PENDING،
 * ويرفض طلبات الإصدار المعلّقة حتى لا يُصدر بقالب مختلف عمّا رُوجع.
 */
export async function updateRecurringTemplateTx(
  tx: Tx,
  tenantId: string,
  id: string,
  input: RecurringTemplateInput,
  actor: RecurringActor,
  audit: RequestContext,
) {
  await lockTemplate(tx, tenantId, id);
  const current = await loadTemplate(tx, tenantId, id);
  if (["CANCELLED", "COMPLETED"].includes(current.status)) {
    throw new HttpError(409, "RECURRING_TEMPLATE_LOCKED", "RECURRING_TEMPLATE_LOCKED");
  }
  await validateTemplateInput(tx, actor, input);

  await tx.recurringInvoiceLine.deleteMany({ where: { templateId: id } });
  await tx.recurringInvoiceLine.createMany({ data: lineData(input.lines).map((line) => ({ ...line, templateId: id })) });
  await tx.recurringInvoiceTemplate.update({
    where: { id },
    data: {
      customerId: input.customerId,
      name: input.name,
      type: input.type,
      paymentMethod: input.paymentMethod,
      frequency: input.frequency,
      intervalCount: input.intervalCount,
      nextIssueDate: input.nextIssueDate,
      endDate: input.endDate,
      maxOccurrences: input.maxOccurrences,
      pricesIncludeVat: input.pricesIncludeVat,
      notes: input.notes ?? null,
      occurrences: 0,
      status: "DRAFT",
      approvalStatus: "PENDING",
      approvedById: null,
      approvedAt: null,
      rejectionReason: null,
    },
  });
  await tx.recurringInvoiceRun.updateMany({
    where: { templateId: id, status: "PENDING_APPROVAL" },
    data: { status: "REJECTED", rejectionReason: "تُعدّل القالب بعد طلب الإصدار" },
  });
  await logTxEvent(tx, auditInput(audit, "RECURRING_TEMPLATE_UNAPPROVED", tenantId, `تعديل ${id}`));
  return serializeRecurringTemplate(await loadTemplate(tx, tenantId, id));
}

export async function approveRecurringTemplateTx(
  tx: Tx,
  tenantId: string,
  id: string,
  actor: RecurringActor,
  audit: RequestContext,
) {
  await lockTemplate(tx, tenantId, id);
  const template = await loadTemplate(tx, tenantId, id);
  if (template.approvalStatus === "APPROVED" && template.status === "ACTIVE") {
    return serializeRecurringTemplate(template);
  }
  if (["CANCELLED", "COMPLETED"].includes(template.status)) {
    throw new HttpError(409, "RECURRING_TEMPLATE_LOCKED", "RECURRING_TEMPLATE_LOCKED");
  }
  assertDistinctApprover(template.createdById, actor.id, actor.isPlatformAdmin);
  if (template.type === "STANDARD") {
    const customer = await tx.customer.findFirst({
      where: { id: template.customerId, tenantId, isActive: true },
      select: { vatNumber: true },
    });
    if (!customer?.vatNumber) throw new HttpError(422, "RECURRING_CUSTOMER_VAT_REQUIRED", "RECURRING_CUSTOMER_VAT_REQUIRED");
  }
  await tx.recurringInvoiceTemplate.update({
    where: { id },
    data: {
      approvalStatus: "APPROVED",
      status: "ACTIVE",
      approvedById: actor.id,
      approvedAt: new Date(),
      rejectionReason: null,
    },
  });
  await logTxEvent(tx, auditInput(audit, "RECURRING_TEMPLATE_APPROVED", tenantId, `اعتماد ${id}`));
  return serializeRecurringTemplate(await loadTemplate(tx, tenantId, id));
}

export async function rejectRecurringTemplateTx(
  tx: Tx,
  tenantId: string,
  id: string,
  reason: string,
  actor: RecurringActor,
  audit: RequestContext,
) {
  await lockTemplate(tx, tenantId, id);
  const template = await loadTemplate(tx, tenantId, id);
  if (["CANCELLED", "COMPLETED"].includes(template.status)) {
    throw new HttpError(409, "RECURRING_TEMPLATE_LOCKED", "RECURRING_TEMPLATE_LOCKED");
  }
  assertDistinctApprover(template.createdById, actor.id, actor.isPlatformAdmin);
  await tx.recurringInvoiceTemplate.update({
    where: { id },
    data: {
      approvalStatus: "REJECTED",
      status: "DRAFT",
      approvedById: null,
      approvedAt: null,
      rejectionReason: reason,
    },
  });
  await tx.recurringInvoiceRun.updateMany({
    where: { templateId: id, status: "PENDING_APPROVAL" },
    data: { status: "REJECTED", rejectionReason: "رفض اعتماد القالب" },
  });
  await logTxEvent(tx, auditInput(audit, "RECURRING_TEMPLATE_REJECTED", tenantId, `رفض ${id}`));
  return serializeRecurringTemplate(await loadTemplate(tx, tenantId, id));
}

export async function setRecurringTemplateStatusTx(
  tx: Tx,
  tenantId: string,
  id: string,
  target: "PAUSED" | "ACTIVE" | "CANCELLED",
  actor: RecurringActor,
  audit: RequestContext,
) {
  await lockTemplate(tx, tenantId, id);
  const template = await loadTemplate(tx, tenantId, id);
  if (target === "ACTIVE") {
    if (template.status !== "PAUSED" || template.approvalStatus !== "APPROVED") {
      throw new HttpError(409, "RECURRING_TEMPLATE_NOT_APPROVED", "RECURRING_TEMPLATE_NOT_APPROVED");
    }
  } else if (target === "PAUSED") {
    if (template.status !== "ACTIVE" && template.status !== "DRAFT") {
      throw new HttpError(409, "RECURRING_TEMPLATE_LOCKED", "RECURRING_TEMPLATE_LOCKED");
    }
  } else if (["CANCELLED", "COMPLETED"].includes(template.status)) {
    throw new HttpError(409, "RECURRING_TEMPLATE_LOCKED", "RECURRING_TEMPLATE_LOCKED");
  }

  await tx.recurringInvoiceTemplate.update({ where: { id }, data: { status: target } });
  if (target === "CANCELLED") {
    await tx.recurringInvoiceRun.updateMany({
      where: { templateId: id, status: "PENDING_APPROVAL" },
      data: { status: "REJECTED", rejectionReason: "إلغاء القالب" },
    });
  }
  await logTxEvent(tx, auditInput(audit, "RECURRING_TEMPLATE_STATUS", tenantId, `${id} → ${target}`));
  return serializeRecurringTemplate(await loadTemplate(tx, tenantId, id));
}

export async function requestRecurringRunTx(
  tx: Tx,
  tenantId: string,
  templateId: string,
  actor: RecurringActor,
  audit: RequestContext,
) {
  await lockTemplate(tx, tenantId, templateId);
  const template = await loadTemplate(tx, tenantId, templateId);
  if (template.status !== "ACTIVE" || template.approvalStatus !== "APPROVED") {
    throw new HttpError(409, "RECURRING_TEMPLATE_NOT_APPROVED", "RECURRING_TEMPLATE_NOT_APPROVED");
  }
  const today = todayUtc();
  if (!isRecurringDue(template.nextIssueDate, template.endDate, today)) {
    throw new HttpError(409, "RECURRING_NOT_DUE", "RECURRING_NOT_DUE");
  }
  if (isRecurringLimitReached(template.occurrences, template.maxOccurrences)) {
    throw new HttpError(409, "RECURRING_LIMIT_REACHED", "RECURRING_LIMIT_REACHED");
  }

  const scheduledFor = template.nextIssueDate;
  const existing = await tx.recurringInvoiceRun.findUnique({
    where: { templateId_scheduledFor: { templateId, scheduledFor } },
    include: recurringRunInclude,
  });
  let runId: string;
  let reopened = false;
  if (existing) {
    runId = existing.id;
    if (existing.status === "REJECTED" || existing.status === "FAILED") {
      await tx.recurringInvoiceRun.update({
        where: { id: existing.id },
        data: {
          status: "PENDING_APPROVAL",
          rejectionReason: null,
          approvedById: null,
          approvedAt: null,
          requestedById: actor.id,
        },
      });
      reopened = true;
    }
  } else {
    const created = await tx.recurringInvoiceRun.create({
      data: {
        tenantId,
        templateId,
        scheduledFor,
        requestedById: actor.id,
      },
    });
    runId = created.id;
  }
  await logTxEvent(
    tx,
    auditInput(audit, "RECURRING_RUN_REQUESTED", tenantId, `${templateId} @ ${isoDay(scheduledFor)}`),
  );
  const run = await loadRun(tx, tenantId, runId);
  return { run: serializeRecurringRun(run), replayed: Boolean(existing) && !reopened };
}

export async function rejectRecurringRunTx(
  tx: Tx,
  tenantId: string,
  runId: string,
  reason: string,
  actor: RecurringActor,
  audit: RequestContext,
) {
  await lockRun(tx, tenantId, runId);
  const run = await loadRun(tx, tenantId, runId);
  if (run.status !== "PENDING_APPROVAL") throw new HttpError(409, "RECURRING_RUN_NOT_PENDING", "RECURRING_RUN_NOT_PENDING");
  assertDistinctApprover(run.requestedById, actor.id, actor.isPlatformAdmin);
  await tx.recurringInvoiceRun.update({
    where: { id: runId },
    data: { status: "REJECTED", rejectionReason: reason },
  });
  await logTxEvent(tx, auditInput(audit, "RECURRING_RUN_REJECTED", tenantId, runId));
  return serializeRecurringRun(await loadRun(tx, tenantId, runId));
}

export type ApproveRecurringRunResult = IssueInvoiceResult & {
  run: ReturnType<typeof serializeRecurringRun>;
  template: ReturnType<typeof serializeRecurringTemplate>;
};

/** الاعتماد النهائي: يُصدر الفاتورة داخل معاملة واحدة، ويقدّم الموعد التالي فقط عند النجاح. */
export async function approveRecurringRunTx(
  tx: Tx,
  tenantId: string,
  runId: string,
  actor: RecurringActor,
  audit: RequestContext,
): Promise<ApproveRecurringRunResult> {
  await lockRun(tx, tenantId, runId);
  const run = await loadRun(tx, tenantId, runId);
  if (run.status !== "PENDING_APPROVAL") throw new HttpError(409, "RECURRING_RUN_NOT_PENDING", "RECURRING_RUN_NOT_PENDING");
  const template = run.template as typeof run.template & RecurringTemplateRow;
  if (template.status !== "ACTIVE" || template.approvalStatus !== "APPROVED") {
    throw new HttpError(409, "RECURRING_TEMPLATE_NOT_APPROVED", "RECURRING_TEMPLATE_NOT_APPROVED");
  }
  assertDistinctApprover(run.requestedById, actor.id, actor.isPlatformAdmin);

  const customer = await tx.customer.findFirst({
    where: { id: template.customerId, tenantId, isActive: true },
    select: { id: true, vatNumber: true },
  });
  if (!customer) throw new HttpError(422, "RECURRING_CUSTOMER_INVALID", "RECURRING_CUSTOMER_INVALID");
  if (template.type === "STANDARD" && !customer.vatNumber) {
    throw new HttpError(422, "RECURRING_CUSTOMER_VAT_REQUIRED", "RECURRING_CUSTOMER_VAT_REQUIRED");
  }

  const issued = await issueInvoice(
    {
      tenantId,
      branchId: template.branchId,
      cashierId: actor.id,
      customerId: customer.id,
      type: template.type as "SIMPLIFIED" | "STANDARD",
      paymentMethod: template.paymentMethod,
      pricesIncludeVat: template.pricesIncludeVat,
      respectReservation: true,
      notes: template.notes ?? undefined,
      lines: template.lines.map((line) => ({
        productId: line.productId,
        name: line.name,
        code: line.code,
        barcode: line.barcode,
        quantity: Number(line.quantity),
        unitPrice: Number(line.unitPrice),
        discountAmount: Number(line.discountAmount),
        taxRate: Number(line.taxRate),
      })),
    },
    tx,
  );

  const next = nextOccurrence(run.scheduledFor, template.frequency, template.intervalCount);
  const completed =
    (template.endDate != null && next.getTime() > template.endDate.getTime()) ||
    isRecurringLimitReached(template.occurrences + 1, template.maxOccurrences);

  await tx.recurringInvoiceRun.update({
    where: { id: runId },
    data: {
      status: "GENERATED",
      invoiceId: issued.invoiceId,
      approvedById: actor.id,
      approvedAt: new Date(),
      rejectionReason: null,
    },
  });
  await tx.recurringInvoiceTemplate.update({
    where: { id: template.id },
    data: {
      occurrences: { increment: 1 },
      nextIssueDate: next,
      status: completed ? "COMPLETED" : "ACTIVE",
    },
  });
  await logTxEvent(
    tx,
    auditInput(audit, "RECURRING_RUN_APPROVED", tenantId, `${runId} → ${issued.invoiceNumber}`),
  );

  return {
    ...issued,
    run: serializeRecurringRun(await loadRun(tx, tenantId, runId)),
    template: serializeRecurringTemplate(await loadTemplate(tx, tenantId, template.id)),
  };
}
