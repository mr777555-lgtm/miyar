import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { HttpError } from "../src/lib/errors";
import { isoDay, todayUtc } from "../src/lib/recurring";
import {
  approveRecurringRunTx,
  approveRecurringTemplateTx,
  createRecurringTemplateTx,
  rejectRecurringRunTx,
  requestRecurringRunTx,
  type RecurringActor,
  type RecurringTemplateInput,
} from "../src/lib/recurring-core";
import type { RequestContext } from "../src/lib/security/audit";

const prisma = new PrismaClient();

const audit: RequestContext = {
  ip: "127.0.0.1", path: "(integration)", method: "POST", userAgent: "recurring-integration",
};

async function expectHttp(promise: Promise<unknown>, status: number, code: string) {
  let thrown: unknown;
  try {
    await promise;
  } catch (error) {
    thrown = error;
  }
  assert.ok(thrown instanceof HttpError, `كان متوقعاً HttpError لكن النتيجة: ${String(thrown)}`);
  assert.equal(thrown.status, status, `الحالة المتوقعة ${status} لكن الفعلية ${thrown.status}`);
  assert.equal(thrown.code, code, `الرمز المتوقع ${code} لكن الفعلي ${thrown.code}`);
}

async function main() {
  const tenant = await prisma.tenant.findFirstOrThrow({ where: { vatNumber: "300000000000003" } });
  const branch = await prisma.branch.findFirstOrThrow({ where: { tenantId: tenant.id, code: "MAIN" } });
  const customer = await prisma.customer.findFirstOrThrow({ where: { tenantId: tenant.id, isActive: true } });
  // نواة الاختبار تستدعي الدوال مباشرة؛ التحقق من isActive يتم في requireAuth بطبقة API.
  const creatorUser = await prisma.user.findFirstOrThrow({
    where: { tenantId: tenant.id, role: "CASHIER" },
  });
  const approverUser = await prisma.user.findFirstOrThrow({
    where: { tenantId: tenant.id, role: "ACCOUNTANT" },
  });
  const stockRow = await prisma.stock.findFirstOrThrow({
    where: { tenantId: tenant.id, branchId: branch.id, quantity: { gte: 2 } },
    orderBy: { quantity: "desc" },
    select: { productId: true, quantity: true },
  });
  const product = await prisma.product.findFirstOrThrow({
    where: { id: stockRow.productId, tenantId: tenant.id, isActive: true },
    select: { id: true, nameAr: true, name: true },
  });

  const creator: RecurringActor = {
    id: creatorUser.id, tenantId: tenant.id, branchId: branch.id, isPlatformAdmin: false,
  };
  const approver: RecurringActor = {
    id: approverUser.id, tenantId: tenant.id, branchId: branch.id, isPlatformAdmin: false,
  };
  const nextIssueDate = todayUtc();
  const suffix = randomUUID().slice(0, 8);
  const input = (name: string): RecurringTemplateInput => ({
    name,
    customerId: customer.id,
    type: "SIMPLIFIED",
    paymentMethod: "CASH",
    frequency: "MONTHLY",
    intervalCount: 1,
    nextIssueDate,
    endDate: null,
    maxOccurrences: 2,
    pricesIncludeVat: false,
    notes: "اختبار انحدار فواتير متكررة",
    lines: [{
      productId: product.id,
      name: product.nameAr || product.name,
      code: "REC-TEST",
      quantity: 1,
      unitPrice: 100,
      discountAmount: 0,
      taxRate: 0.15,
    }],
  });

  // 1) القالب يبدأ غير معتمد — لا طلب إصدار ولا فاتورة قبل موافقة صريحة
  const template = await prisma.$transaction((tx) =>
    createRecurringTemplateTx(tx, input(`REC-${suffix}-A`), creator, audit),
  );
  assert.equal(template.status, "DRAFT");
  assert.equal(template.approvalStatus, "PENDING");
  assert.equal(template.lines.length, 1);

  await expectHttp(
    prisma.$transaction((tx) => requestRecurringRunTx(tx, tenant.id, template.id, creator, audit)),
    409, "RECURRING_TEMPLATE_NOT_APPROVED",
  );
  await expectHttp(
    prisma.$transaction((tx) => approveRecurringTemplateTx(tx, tenant.id, template.id, creator, audit)),
    403, "RECURRING_SEPARATION_OF_DUTIES",
  );

  // 2) الاعتماد من مستخدم آخر يفعّل القالب، ثم طلب إصدار يبقى معلّقاً
  const approved = await prisma.$transaction((tx) =>
    approveRecurringTemplateTx(tx, tenant.id, template.id, approver, audit),
  );
  assert.equal(approved.status, "ACTIVE");
  assert.equal(approved.approvalStatus, "APPROVED");
  assert.equal(approved.approvedBy, approverUser.name);

  const requested = await prisma.$transaction((tx) =>
    requestRecurringRunTx(tx, tenant.id, template.id, creator, audit),
  );
  assert.equal(requested.replayed, false);
  assert.equal(requested.run.status, "PENDING_APPROVAL");
  const replayed = await prisma.$transaction((tx) =>
    requestRecurringRunTx(tx, tenant.id, template.id, creator, audit),
  );
  assert.equal(replayed.run.id, requested.run.id);
  assert.equal(replayed.replayed, true);
  assert.equal(
    await prisma.recurringInvoiceRun.count({ where: { templateId: template.id } }),
    1,
    "الموعد الواحد لا يُنشئ طلبين",
  );

  await expectHttp(
    prisma.$transaction((tx) => approveRecurringRunTx(tx, tenant.id, requested.run.id, creator, audit)),
    403, "RECURRING_SEPARATION_OF_DUTIES",
  );

  // 3) الاعتماد النهائي يُصدر فاتورة ZATCA كاملة ويقدّم الاستحقاق التالي فقط عند النجاح
  const before = Number(stockRow.quantity);
  const issued = await prisma.$transaction((tx) =>
    approveRecurringRunTx(tx, tenant.id, requested.run.id, approver, audit),
  );
  assert.ok(issued.invoiceNumber.startsWith("INV-"), "رقم الفاتورة من تسلسل ZATCA");
  assert.equal(issued.run.status, "GENERATED");
  assert.equal(issued.run.invoiceNumber, issued.invoiceNumber);
  assert.equal(issued.template.occurrences, 1);
  assert.equal(issued.template.nextIssueDate, isoDay(new Date(Date.UTC(
    nextIssueDate.getUTCFullYear(), nextIssueDate.getUTCMonth() + 1, nextIssueDate.getUTCDate(),
  ))));

  const invoice = await prisma.invoice.findUniqueOrThrow({
    where: { id: issued.invoiceId },
    include: { lines: true, journalEntry: { include: { lines: true } } },
  });
  assert.equal(invoice.status, "ISSUED");
  assert.equal(Number(invoice.totalIncludingVat), 115);
  assert.equal(Number(invoice.vatAmount), 15);
  assert.ok(invoice.qrCode && invoice.invoiceHash && invoice.xmlContent, "QR/Hash/UBL من نواة ZATCA");
  assert.ok(invoice.journalEntry, "قيد محاسبي آلي");
  const debit = invoice.journalEntry.lines.reduce((sum, line) => sum + Number(line.debit), 0);
  const credit = invoice.journalEntry.lines.reduce((sum, line) => sum + Number(line.credit), 0);
  assert.equal(debit.toFixed(2), credit.toFixed(2), "القيد متوازن");
  const after = await prisma.stock.findFirstOrThrow({
    where: { branchId: branch.id, productId: product.id },
    select: { quantity: true },
  });
  assert.equal(Number(after.quantity), before - 1, "الفاتورة المتكررة تخصم المخزون مرة واحدة");

  const runRow = await prisma.recurringInvoiceRun.findUniqueOrThrow({ where: { id: requested.run.id } });
  assert.equal(runRow.invoiceId, invoice.id);
  assert.equal(runRow.approvedById, approverUser.id);
  await expectHttp(
    prisma.$transaction((tx) => approveRecurringRunTx(tx, tenant.id, requested.run.id, approver, audit)),
    409, "RECURRING_RUN_NOT_PENDING",
  );

  // 4) الرفض لا يُصدر فاتورة، وإعادة الطلب تُعيد نفس السجل للاعتماد
  const second = await prisma.$transaction((tx) =>
    createRecurringTemplateTx(tx, input(`REC-${suffix}-B`), creator, audit),
  );
  await prisma.$transaction((tx) => approveRecurringTemplateTx(tx, tenant.id, second.id, approver, audit));
  const pending = await prisma.$transaction((tx) =>
    requestRecurringRunTx(tx, tenant.id, second.id, creator, audit),
  );
  const rejected = await prisma.$transaction((tx) =>
    rejectRecurringRunTx(tx, tenant.id, pending.run.id, "مخزون غير كافٍ", approver, audit),
  );
  assert.equal(rejected.status, "REJECTED");
  assert.equal(
    await prisma.invoice.count({ where: { tenantId: tenant.id, recurringRun: { id: pending.run.id } } }),
    0,
    "الطلب المرفوض لا ينتج فاتورة",
  );
  const reopened = await prisma.$transaction((tx) =>
    requestRecurringRunTx(tx, tenant.id, second.id, creator, audit),
  );
  assert.equal(reopened.run.id, pending.run.id);
  assert.equal(reopened.run.status, "PENDING_APPROVAL");
  await prisma.$transaction((tx) =>
    approveRecurringRunTx(tx, tenant.id, pending.run.id, approver, audit),
  );
  assert.equal(
    await prisma.recurringInvoiceRun.count({ where: { templateId: second.id, status: "GENERATED" } }),
    1,
  );

  console.log(`✅ متكررة: قالب ${template.name} ← اعتماد ← طلب ${requested.run.id} ← فاتورة ${issued.invoiceNumber} ← رفض/إعادة طلب ← مخزون ${before} → ${Number(after.quantity)}`);
}

main()
  .catch((error) => { console.error(error); process.exit(1); })
  .finally(() => prisma.$disconnect());
