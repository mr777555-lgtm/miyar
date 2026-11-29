import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { invoiceBalance } from "../src/lib/accounting/payables";
import { cancelSupplierInvoiceTx, createSupplierInvoiceTx } from "../src/lib/accounting/supplier-invoices";
import { createVoucherTx } from "../src/lib/accounting/vouchers";
import { HttpError } from "../src/lib/errors";
import { receivePurchaseOrderTx } from "../src/lib/purchase-receipt";
import type { RequestContext } from "../src/lib/security/audit";

const prisma = new PrismaClient();

async function main() {
  const tenant = await prisma.tenant.findFirstOrThrow({ where: { vatNumber: "300000000000003" } });
  const branch = await prisma.branch.findFirstOrThrow({ where: { tenantId: tenant.id, code: "MAIN" } });
  const product = await prisma.product.findFirstOrThrow({ where: { tenantId: tenant.id, sku: "SUB-4-2HP" } });
  const before = await prisma.stock.findFirstOrThrow({ where: { branchId: branch.id, productId: product.id } });
  const movementsBefore = await prisma.stockMovement.count({
    where: { tenantId: tenant.id, branchId: branch.id, productId: product.id, type: "PURCHASE" },
  });

  const stamp = Date.now().toString(36);
  const supplier = await prisma.supplier.create({
    data: { tenantId: tenant.id, name: `مورد اختبار ${stamp}`, nameAr: `مورد اختبار ${stamp}` },
  });
  const order = await prisma.purchaseOrder.create({
    data: {
      tenantId: tenant.id,
      branchId: branch.id,
      supplierId: supplier.id,
      number: `PO-TEST-${stamp}`,
      orderDate: new Date(),
      status: "APPROVED",
      subtotal: 100,
      vatAmount: 15,
      total: 115,
      lines: {
        create: [
          {
            lineNumber: 1, itemName: product.nameAr ?? product.name, productId: product.id,
            quantity: 4, unitPrice: 10, taxRate: 0.15, taxAmount: 6, lineTotal: 46,
          },
          {
            lineNumber: 2, itemName: "خدمة بدون مخزون", productId: null,
            quantity: 2, unitPrice: 20, taxRate: 0.15, taxAmount: 6, lineTotal: 46,
          },
        ],
      },
    },
    include: { lines: { orderBy: { lineNumber: "asc" } } },
  });
  const [stockLine, freeLine] = order.lines;

  const partial = await prisma.$transaction((tx) =>
    receivePurchaseOrderTx(tx, order.id, { [stockLine.id]: 1.5, [freeLine.id]: 1 }),
  );
  assert.equal(partial.status, "PARTIALLY_RECEIVED");
  assert.equal(partial.receivedLines, 2);
  assert.equal(partial.stockMovements, 1, "الصنف الحر لا يُنشأ حركة مخزون");

  let after = await prisma.stock.findFirstOrThrow({ where: { branchId: branch.id, productId: product.id } });
  assert.equal(Number(after.quantity), Number(before.quantity) + 1.5);
  const movement = await prisma.stockMovement.findFirstOrThrow({
    where: { tenantId: tenant.id, productId: product.id, reference: order.number },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(Number(movement.quantity), 1.5);
  assert.equal(movement.type, "PURCHASE");
  assert.equal(movement.reference, order.number);

  const complete = await prisma.$transaction((tx) =>
    receivePurchaseOrderTx(tx, order.id, { [stockLine.id]: 2.5, [freeLine.id]: 1 }),
  );
  assert.equal(complete.status, "RECEIVED");
  after = await prisma.stock.findFirstOrThrow({ where: { branchId: branch.id, productId: product.id } });
  assert.equal(Number(after.quantity), Number(before.quantity) + 4);

  const movementsAfter = await prisma.stockMovement.count({
    where: { tenantId: tenant.id, branchId: branch.id, productId: product.id, type: "PURCHASE" },
  });
  assert.equal(movementsAfter - movementsBefore, 2, "استلامان جزئيان = حركتان، لا حركة لكل سطر");

  const lines = await prisma.purchaseOrderLine.findMany({ where: { purchaseOrderId: order.id } });
  assert.equal(Number(lines.find((row) => row.id === stockLine.id)?.receivedQuantity), 4);
  assert.equal(Number(lines.find((row) => row.id === freeLine.id)?.receivedQuantity), 2);
  const finalized = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: order.id } });
  assert.equal(finalized.status, "RECEIVED");
  assert.ok(finalized.receivedAt);

  await assert.rejects(
    prisma.$transaction((tx) => receivePurchaseOrderTx(tx, order.id, { [stockLine.id]: 1 })),
    (error: unknown) => error instanceof HttpError && error.status === 409,
  );
  const unchanged = await prisma.stock.findFirstOrThrow({ where: { branchId: branch.id, productId: product.id } });
  assert.equal(Number(unchanged.quantity), Number(before.quantity) + 4, "الاستلام المرفوض لا يغيّر المخزون");

  // فاتورة المورد: قيد متوازن بلا تغيير المخزون، ثم سداد واحد والذمم مشتقة
  const audit: RequestContext = {
    ip: "127.0.0.1", path: "(integration)", method: "POST", userAgent: "purchase-integration",
  };
  const cash = await prisma.account.findFirstOrThrow({ where: { tenantId: tenant.id, code: "1100", isActive: true } });
  const payable = await prisma.account.findFirstOrThrow({ where: { tenantId: tenant.id, code: "2100", isActive: true } });
  const stockBeforeInvoice = Number(unchanged.quantity);

  const invoice = await prisma.$transaction((tx) =>
    createSupplierInvoiceTx(
      tx,
      {
        tenantId: tenant.id,
        branchId: branch.id,
        purchaseOrderId: order.id,
        invoiceDate: new Date().toISOString().slice(0, 10),
        lines: [
          { purchaseOrderLineId: stockLine.id, quantity: 4 },
          { purchaseOrderLineId: freeLine.id, quantity: 2 },
        ],
      },
      audit,
    ),
  );
  assert.ok(invoice.number.startsWith("SINV-"), "رقم فاتورة المورد تسلسلي مستقل");
  assert.equal(invoice.total, 92, "الفاتورة تُحسب من الأسعار الصافية للسطور لا من إجمالي الأمر");
  assert.equal(invoice.balance, 92);

  const journal = await prisma.journalEntry.findFirstOrThrow({
    where: { supplierInvoiceId: invoice.supplierInvoiceId },
    include: { lines: true },
  });
  const debit = journal.lines.reduce((sum, line) => sum + Number(line.debit), 0);
  const credit = journal.lines.reduce((sum, line) => sum + Number(line.credit), 0);
  assert.equal(debit.toFixed(2), credit.toFixed(2), "قيد فاتورة المورد متوازن");
  assert.equal(credit.toFixed(2), invoice.total.toFixed(2));
  assert.equal(
    Number((await prisma.stock.findFirstOrThrow({ where: { branchId: branch.id, productId: product.id } })).quantity),
    stockBeforeInvoice,
    "الفواتير لا تزيد المخزون — الاستلام وحده فعل ذلك",
  );

  await assert.rejects(
    prisma.$transaction((tx) =>
      createSupplierInvoiceTx(
        tx,
        {
          tenantId: tenant.id, branchId: branch.id, purchaseOrderId: order.id,
          invoiceDate: new Date().toISOString().slice(0, 10),
          lines: [{ purchaseOrderLineId: stockLine.id, quantity: 0.5 }],
        },
        audit,
      ),
    ),
    (error: unknown) => error instanceof HttpError && error.status === 422,
    "لا فوترة لكمية تجاوزت الاستلام",
  );

  const voucher = await prisma.$transaction((tx) =>
    createVoucherTx(
      tx,
      {
        tenantId: tenant.id, type: "PAYMENT", accountKind: "CASH", branchId: branch.id,
        date: new Date().toISOString().slice(0, 10),
        accountId: cash.id, counterAccountId: payable.id,
        supplierId: supplier.id, supplierInvoiceId: invoice.supplierInvoiceId,
        partyName: supplier.name, amount: 40, method: "CASH",
      },
      audit,
    ),
  );
  assert.equal(voucher.supplierInvoiceId, invoice.supplierInvoiceId, "سند الدفع مرتبط بفاتورة واحدة");

  const readBalance = async () => {
    const row = await prisma.supplierInvoice.findUniqueOrThrow({ where: { id: invoice.supplierInvoiceId } });
    const rows = await prisma.voucher.findMany({
      where: { tenantId: tenant.id, supplierInvoiceId: invoice.supplierInvoiceId },
      select: { supplierInvoiceId: true, status: true, amount: true },
    });
    return invoiceBalance(
      { id: row.id, supplierId: row.supplierId, status: String(row.status), total: Number(row.total) },
      rows.map((item) => ({ supplierInvoiceId: item.supplierInvoiceId, status: String(item.status), amount: Number(item.amount) })),
    );
  };
  assert.equal(await readBalance(), 52, "الذمم مشتقة: 92 - 40");

  await assert.rejects(
    prisma.$transaction((tx) =>
      createVoucherTx(
        tx,
        {
          tenantId: tenant.id, type: "PAYMENT", accountKind: "CASH", branchId: branch.id,
          date: new Date().toISOString().slice(0, 10),
          accountId: cash.id, counterAccountId: payable.id,
          supplierId: supplier.id, supplierInvoiceId: invoice.supplierInvoiceId,
          partyName: supplier.name, amount: 60, method: "CASH",
        },
        audit,
      ),
    ),
    (error: unknown) => error instanceof Error && error.message === "VOUCHER_PAYMENT_EXCEEDS_BALANCE",
    "لا دفع يتجاوز الرصيد المشتق",
  );

  const cancelled = await prisma.$transaction((tx) =>
    cancelSupplierInvoiceTx(tx, tenant.id, invoice.supplierInvoiceId, "اختبار انحدار", audit),
  );
  assert.equal(cancelled.paymentCancelled, true, "إلغاء الفاتورة يعكس سند الدفع أيضاً");
  assert.ok(cancelled.reversalEntryNumber.startsWith("JE-"), "الإلغاء بقيد عكسي لا بحذف");
  assert.equal((await prisma.voucher.findUniqueOrThrow({ where: { id: voucher.id } })).status, "CANCELLED");
  assert.equal(await readBalance(), 0, "الفاتورة الملغاة وسندها الملغي لا يتركان ذمماً");
  assert.equal(
    await prisma.journalEntry.count({
      where: { tenantId: tenant.id, supplierInvoiceId: invoice.supplierInvoiceId, reference: `REV-${invoice.number}` },
    }),
    1,
    "قيد عكسي واحد للفاتورة",
  );

  const reissued = await prisma.$transaction((tx) =>
    createSupplierInvoiceTx(
      tx,
      {
        tenantId: tenant.id, branchId: branch.id, purchaseOrderId: order.id,
        invoiceDate: new Date().toISOString().slice(0, 10),
        lines: [{ purchaseOrderLineId: stockLine.id, quantity: 1 }],
      },
      audit,
    ),
  );
  assert.ok(reissued.number !== invoice.number, "الكمية تحرّرت بعد الإلغاء ويمكن فوترتها من جديد");

  console.log(`✅ مشتريات: مورد ← أمر ${order.number} ← استلام ← مخزون ${Number(before.quantity)} → ${Number(unchanged.quantity)} ← فاتورة ${invoice.number} ← سداد ← إلغاء عكسي`);
}

main()
  .catch((error) => { console.error(error); process.exit(1); })
  .finally(() => prisma.$disconnect());
