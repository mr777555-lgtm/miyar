import type { Prisma } from "@prisma/client";
import { calculateDocument, type CalculatedDoc } from "../documents";
import { HttpError } from "../errors";
import { planSupplierInvoiceLines, type InvoiceableLine } from "../purchasing";
import { documentNumber } from "../sequence";
import { logTxAudit } from "../security/audit-log";
import { logTxEvent, type RequestContext } from "../security/audit";
import { round2 } from "../utils";
import { invoiceBalance } from "./payables";
import { cancelVoucherTx } from "./vouchers";
import { reverseLines } from "./voucher-math";

export type SupplierInvoiceJournalInput = {
  tenantId: string;
  supplierInvoiceId: string;
  entryNumber: string;
  date: Date;
  description: string;
  reference: string;
  lines: CalculatedDoc["lines"];
  vatAmount: number;
  total: number;
  createdById?: string | null;
};

/**
 * قيد فاتورة المورد: مدين المخزون (1300) للأصناف، مدين المصروفات (5000) للخدمات،
 * مدين ضريبة المدخلات (2250)، دائن الموردين (2100). الاستلام رفع المخزون مسبقاً؛
 * هنا يُسجَّل الالتزام المحاسبي فقط ولا تُنشأ حركة مخزون جديدة.
 */
export async function createSupplierInvoiceJournalTx(
  tx: Prisma.TransactionClient,
  input: SupplierInvoiceJournalInput,
) {
  const accounts = await tx.account.findMany({
    where: {
      tenantId: input.tenantId,
      code: { in: ["1300", "5000", "2250", "2100"] },
      isActive: true,
    },
    select: { id: true, code: true },
  });
  const byCode = new Map(accounts.map((account) => [account.code, account.id]));
  const stock = byCode.get("1300");
  const expense = byCode.get("5000");
  const inputVat = byCode.get("2250");
  const payable = byCode.get("2100");
  if (!stock || !expense || !inputVat || !payable) {
    throw new Error("CHART_OF_ACCOUNTS_INCOMPLETE");
  }

  const byAccount = new Map<string, number>();
  for (const line of input.lines) {
    const net = round2(Number(line.lineTotal) - Number(line.taxAmount));
    if (net <= 0) continue;
    const accountId = line.productId ? stock : expense;
    byAccount.set(accountId, round2((byAccount.get(accountId) ?? 0) + net));
  }
  const vat = round2(Number(input.vatAmount));
  const total = round2(Number(input.total));
  const debits = round2([...byAccount.values()].reduce((sum, value) => sum + value, 0) + vat);
  if (Math.abs(debits - total) > 0.01) throw new Error("SUPPLIER_INVOICE_JOURNAL_UNBALANCED");

  const lines: Array<{ lineNumber: number; accountId: string; debit: number; credit: number; description: string }> = [];
  for (const [accountId, amount] of byAccount) {
    lines.push({
      lineNumber: lines.length + 1,
      accountId,
      debit: amount,
      credit: 0,
      description: accountId === stock ? "مخزون — فاتورة مورد" : "مصروف — فاتورة مورد",
    });
  }
  if (vat > 0) {
    lines.push({ lineNumber: lines.length + 1, accountId: inputVat, debit: vat, credit: 0, description: "ضريبة مدخلات" });
  }
  lines.push({ lineNumber: lines.length + 1, accountId: payable, debit: 0, credit: total, description: "ذمم الموردين" });

  return tx.journalEntry.create({
    data: {
      tenantId: input.tenantId,
      entryNumber: input.entryNumber,
      date: input.date,
      description: input.description,
      source: "PURCHASE_INVOICE",
      reference: input.reference,
      supplierInvoiceId: input.supplierInvoiceId,
      createdById: input.createdById ?? null,
      status: "POSTED",
      lines: { create: lines },
    },
  });
}

export type CreateSupplierInvoiceTxInput = {
  tenantId: string;
  branchId: string;
  createdById?: string | null;
  purchaseOrderId: string;
  invoiceDate: string;
  dueDate?: string | null;
  supplierReference?: string | null;
  notes?: string | null;
  vatRate?: number;
  lines: Array<{ purchaseOrderLineId: string; quantity: number }>;
};

/**
 * نواة إنشاء فاتورة المورد داخل المعاملة المُمرَّرة: لا كميات تتجاوز الاستلام،
 * رقم تسلسلي لكل شركة/سنة، قيد متوازن، ولا أي تعديل على المخزون.
 */
export async function createSupplierInvoiceTx(
  tx: Prisma.TransactionClient,
  input: CreateSupplierInvoiceTxInput,
  audit: RequestContext,
) {
  // منع فاتورتين متزامنتين تستخدمين نفس الكمية المستلمة.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`supplier-invoice-order:${input.purchaseOrderId}`})::bigint)`;

  const order = await tx.purchaseOrder.findFirst({
    where: { id: input.purchaseOrderId, tenantId: input.tenantId },
    include: {
      supplier: { select: { id: true, name: true, isActive: true } },
      lines: { orderBy: { lineNumber: "asc" } },
    },
  });
  if (!order) throw new HttpError(404, "أمر الشراء غير موجود");
  if (order.branchId !== input.branchId) throw new HttpError(403, "أمر الشراء يعود لفرع آخر");
  if (!["APPROVED", "PARTIALLY_RECEIVED", "RECEIVED"].includes(order.status)) {
    throw new HttpError(409, "لا يمكن فوترة أمر شراء مسودة أو ملغي");
  }
  if (!order.supplier.isActive) throw new HttpError(409, "المورد موقوف — لا يمكن فوترته");

  const priorLines = await tx.supplierInvoiceLine.findMany({
    where: {
      supplierInvoice: { tenantId: input.tenantId, status: "POSTED" },
      purchaseOrderLineId: { in: order.lines.map((line) => line.id) },
    },
    select: { purchaseOrderLineId: true, quantity: true },
  });
  const invoiced = new Map<string, number>();
  for (const prior of priorLines) {
    const id = prior.purchaseOrderLineId;
    invoiced.set(id, round2((invoiced.get(id) ?? 0) + Number(prior.quantity)));
  }

  const invoiceable: InvoiceableLine[] = order.lines.map((line) => ({
    id: line.id,
    productId: line.productId,
    itemName: line.itemName,
    itemCode: line.itemCode,
    description: line.description,
    quantity: Number(line.quantity),
    receivedQuantity: Number(line.receivedQuantity),
    invoicedQuantity: invoiced.get(line.id) ?? 0,
    unitPrice: Number(line.unitPrice),
    discountAmount: Number(line.discountAmount),
    taxRate: Number(line.taxRate),
  }));
  const planned = planSupplierInvoiceLines(invoiceable, input.lines);
  const vatRate = input.vatRate ?? Number(order.vatRate);
  const calc = calculateDocument(
    planned.map((line) => ({
      productId: line.productId,
      itemName: line.itemName,
      itemCode: line.itemCode,
      description: line.description,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discountAmount: line.discountAmount,
      taxRate: vatRate > 0 ? vatRate : line.taxRate,
    })),
    vatRate,
  );

  const date = new Date(`${input.invoiceDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) throw new HttpError(422, "تاريخ الفاتورة غير صالح");
  const dueDate = input.dueDate ? new Date(`${input.dueDate}T00:00:00Z`) : null;
  if (dueDate && Number.isNaN(dueDate.getTime())) throw new HttpError(422, "تاريخ الاستحقاق غير صالح");
  const year = date.getUTCFullYear();
  const number = await documentNumber(tx, input.tenantId, "supplierInvoice", year);

  const invoice = await tx.supplierInvoice.create({
    data: {
      tenantId: input.tenantId,
      branchId: input.branchId,
      supplierId: order.supplierId,
      purchaseOrderId: order.id,
      number,
      invoiceDate: date,
      dueDate,
      supplierReference: input.supplierReference?.trim() || null,
      notes: input.notes?.trim() || null,
      currency: order.currency,
      subtotal: calc.subtotal,
      discountAmount: calc.discountAmount,
      vatRate,
      vatAmount: calc.vatAmount,
      total: calc.total,
      status: "POSTED",
      createdById: input.createdById ?? null,
      lines: {
        create: calc.lines.map((line, index) => ({
          purchaseOrderLineId: planned[index].purchaseOrderLineId,
          productId: line.productId,
          lineNumber: line.lineNumber,
          itemName: line.itemName,
          itemCode: line.itemCode,
          description: line.description,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          discountAmount: line.discountAmount,
          taxRate: line.taxRate,
          taxAmount: line.taxAmount,
          lineTotal: line.lineTotal,
        })),
      },
    },
  });

  const journal = await createSupplierInvoiceJournalTx(tx, {
    tenantId: input.tenantId,
    supplierInvoiceId: invoice.id,
    entryNumber: await documentNumber(tx, input.tenantId, "journal", year),
    date,
    description: `فاتورة مورد ${number} — ${order.supplier.name}`,
    reference: number,
    lines: calc.lines,
    vatAmount: calc.vatAmount,
    total: calc.total,
    createdById: input.createdById ?? null,
  });

  const result = {
    supplierInvoiceId: invoice.id,
    number,
    purchaseOrderId: order.id,
    supplierId: order.supplierId,
    status: invoice.status as string,
    total: round2(Number(invoice.total)),
    balance: round2(Number(invoice.total)),
    journalEntryNumber: journal.entryNumber,
    lines: calc.lines.length,
  };

  await logTxEvent(tx, {
    ...audit,
    type: "SUPPLIER_INVOICE_CREATED",
    severity: "info",
    tenantId: input.tenantId,
    detail: `فاتورة مورد ${number} بواسطة ${input.createdById ?? "نظام"}`,
    source: "purchasing",
  });
  await logTxAudit(tx, {
    tenantId: input.tenantId,
    userId: input.createdById ?? null,
    action: "SUPPLIER_INVOICE_CREATED",
    entity: "SupplierInvoice",
    entityId: invoice.id,
    changes: { number, purchaseOrderId: order.id, total: calc.total, journal: journal.entryNumber },
    ip: audit.ip,
    userAgent: audit.userAgent,
  });

  return result;
}

export const supplierInvoiceInclude = {
  supplier: { select: { id: true, name: true, nameAr: true, vatNumber: true } },
  purchaseOrder: { select: { id: true, number: true } },
  lines: { orderBy: { lineNumber: "asc" } },
  journals: {
    orderBy: { createdAt: "asc" },
    include: { lines: { include: { account: true }, orderBy: { lineNumber: "asc" } } },
  },
  paymentVoucher: { select: { id: true, number: true, amount: true, status: true, date: true } },
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.SupplierInvoiceInclude;

export type SupplierInvoiceWithRelations = Prisma.SupplierInvoiceGetPayload<{
  include: typeof supplierInvoiceInclude;
}>;

export function serializeSupplierInvoice(invoice: SupplierInvoiceWithRelations) {
  const base = {
    id: invoice.id,
    number: invoice.number,
    purchaseOrderId: invoice.purchaseOrderId,
    purchaseOrderNumber: invoice.purchaseOrder.number,
    supplierId: invoice.supplierId,
    supplier: invoice.supplier,
    invoiceDate: invoice.invoiceDate.toISOString().slice(0, 10),
    dueDate: invoice.dueDate?.toISOString().slice(0, 10) ?? null,
    supplierReference: invoice.supplierReference,
    notes: invoice.notes,
    currency: invoice.currency,
    subtotal: Number(invoice.subtotal),
    discountAmount: Number(invoice.discountAmount),
    vatRate: Number(invoice.vatRate),
    vatAmount: Number(invoice.vatAmount),
    total: Number(invoice.total),
    status: invoice.status as string,
    createdAt: invoice.createdAt.toISOString(),
    lines: invoice.lines.map((line) => ({
      id: line.id,
      purchaseOrderLineId: line.purchaseOrderLineId,
      lineNumber: line.lineNumber,
      itemName: line.itemName,
      itemCode: line.itemCode,
      quantity: Number(line.quantity),
      unitPrice: Number(line.unitPrice),
      discountAmount: Number(line.discountAmount),
      taxRate: Number(line.taxRate),
      taxAmount: Number(line.taxAmount),
      lineTotal: Number(line.lineTotal),
    })),
    journals: invoice.journals.map((journal) => ({
      id: journal.id,
      entryNumber: journal.entryNumber,
      date: journal.date.toISOString().slice(0, 10),
      description: journal.description,
      lines: journal.lines.map((line) => ({
        accountCode: line.account.code,
        accountName: line.account.nameAr ?? line.account.name,
        debit: Number(line.debit),
        credit: Number(line.credit),
      })),
    })),
    paymentVoucher: invoice.paymentVoucher
      ? {
          id: invoice.paymentVoucher.id,
          number: invoice.paymentVoucher.number,
          amount: Number(invoice.paymentVoucher.amount),
          status: invoice.paymentVoucher.status as string,
          date: invoice.paymentVoucher.date.toISOString().slice(0, 10),
        }
      : null,
  };
  const balance = invoiceBalance(
    { id: invoice.id, supplierId: invoice.supplierId, status: String(invoice.status), total: Number(invoice.total) },
    invoice.paymentVoucher
      ? [{ supplierInvoiceId: invoice.id, status: String(invoice.paymentVoucher.status), amount: Number(invoice.paymentVoucher.amount) }]
      : [],
  );
  return { ...base, balance, paidAmount: round2(Number(invoice.total) - balance) };
}

/**
 * إلغاء فاتورة المورد بقيد عكسي. إن كان لها سند دفع مرحّل أُلغي هو أيضاً بقيد عكسي،
 * وإلا عُكس الالتزام وحده. لا يُحذف أي سجل، وتتحرّر الكميات لفاتورة جديدة.
 */
export async function cancelSupplierInvoiceTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  invoiceId: string,
  reason: string | null,
  audit: RequestContext,
) {
  const invoice = await tx.supplierInvoice.findFirst({
    where: { id: invoiceId, tenantId },
    include: {
      journals: {
        orderBy: { createdAt: "asc" },
        include: { lines: { orderBy: { lineNumber: "asc" } } },
      },
      paymentVoucher: true,
    },
  });
  if (!invoice) throw new HttpError(404, "فاتورة المورد غير موجودة");
  if (invoice.status === "CANCELLED") throw new HttpError(409, "تم إلغاء هذه الفاتورة مسبقاً");
  const original = invoice.journals[0];
  if (!original) throw new HttpError(409, "القيد المحاسبي للفاتورة غير موجود");

  const claimed = await tx.supplierInvoice.updateMany({
    where: { id: invoiceId, tenantId, status: "POSTED" },
    data: { status: "CANCELLED" },
  });
  if (claimed.count !== 1) throw new HttpError(409, "تم إلغاء هذه الفاتورة مسبقاً");

  let paymentCancelled = false;
  if (invoice.paymentVoucher?.status === "POSTED") {
    await cancelVoucherTx(tx, tenantId, invoice.paymentVoucher.id, reason, audit);
    paymentCancelled = true;
  }

  // تأريخ العكس بتاريخ الإلغاء لا بتاريخ الفاتورة حتى لا تُفتح فترات مغلقة.
  const now = new Date();
  const reversal = await tx.journalEntry.create({
    data: {
      tenantId,
      entryNumber: await documentNumber(tx, tenantId, "journal", now.getUTCFullYear()),
      date: now,
      description: `عكس فاتورة مورد ${invoice.number}${reason?.trim() ? ` — ${reason.trim()}` : ""}`,
      source: "PURCHASE_INVOICE",
      reference: `REV-${invoice.number}`,
      supplierInvoiceId: invoiceId,
      status: "POSTED",
      lines: {
        create: reverseLines(original.lines).map((line) => ({
          lineNumber: line.lineNumber,
          accountId: line.accountId,
          debit: line.debit,
          credit: line.credit,
          description: line.description,
        })),
      },
    },
  });

  await logTxEvent(tx, {
    ...audit,
    type: "SUPPLIER_INVOICE_CANCELLED",
    severity: "warning",
    detail: `أُلغيت فاتورة المورد ${invoice.number} بقيد عكسي ${reversal.entryNumber}`,
    source: "purchasing",
    tenantId,
  });

  return {
    invoiceId,
    number: invoice.number,
    status: "CANCELLED" as const,
    reversalEntryNumber: reversal.entryNumber,
    paymentCancelled,
  };
}
