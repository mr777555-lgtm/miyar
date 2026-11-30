import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { invoiceBalance, payableSummary } from "../src/lib/accounting/payables";
import { HttpError } from "../src/lib/errors";
import {
  assertCancellable, planReceipt, planSupplierInvoiceLines, PURCHASE_TRANSITIONS,
} from "../src/lib/purchasing";

const root = path.resolve(__dirname, "..");
const source = (relative: string) => readFile(path.join(root, relative), "utf8");

const line = (id: string, quantity: number, received = 0, productId: string | null = id) => ({
  id, productId, itemName: `صنف ${id}`, quantity, receivedQuantity: received,
});

function statusOf(promise: Promise<unknown>, code: number) {
  return promise.then(
    () => { throw new Error(`كان متوقعاً رفض العملية بالحالة ${code}`); },
    (error: unknown) => {
      assert.ok(error instanceof HttpError, "يجب أن يكون خطأ HTTP مقصوداً");
      assert.equal(error.status, code);
    },
  );
}

async function main() {
  // انتقالات مغلقة: لا استلام قبل الاعتماد، ولا عودة من الاستلام أو الإلغاء
  assert.deepEqual(PURCHASE_TRANSITIONS.DRAFT, ["APPROVED", "CANCELLED"]);
  assert.deepEqual(PURCHASE_TRANSITIONS.APPROVED, ["CANCELLED"]);
  for (const terminal of ["PARTIALLY_RECEIVED", "RECEIVED", "CANCELLED"] as const) {
    assert.deepEqual(PURCHASE_TRANSITIONS[terminal], []);
  }

  const lines = [line("a", 10, 2), line("b", 5, 0, null)];
  const partial = planReceipt(lines, { a: 3 });
  assert.equal(partial.status, "PARTIALLY_RECEIVED");
  assert.equal(partial.allReceived, false);
  assert.deepEqual(partial.planned.map((item) => item.quantity), [3, 5], "غير المحدد يعني كل المتبقي");

  const full = planReceipt(lines, { a: 8, b: 5 });
  assert.equal(full.status, "RECEIVED");
  assert.equal(full.allReceived, true);
  assert.equal(full.planned.length, 2);

  const unspecified = planReceipt(lines, {});
  assert.deepEqual(unspecified.planned.map((item) => item.quantity), [8, 5], "الغياب يعني كل المتبقي");

  await statusOf(Promise.resolve().then(() => planReceipt(lines, { a: 9 })), 422);
  await statusOf(Promise.resolve().then(() => planReceipt(lines, { unknown: 1 })), 422);
  await statusOf(Promise.resolve().then(() => planReceipt(lines, { a: -1 })), 422);
  await statusOf(Promise.resolve().then(() => planReceipt([line("a", 2, 2)], {})), 409);

  assertCancellable("DRAFT", 0);
  assertCancellable("APPROVED", 0);
  await statusOf(Promise.resolve().then(() => assertCancellable("APPROVED", 1)), 409);
  await statusOf(Promise.resolve().then(() => assertCancellable("RECEIVED", 0)), 409);

  // المسار: قفل + idempotency + كل كتابات المخزون داخل معاملة واحدة
  const receive = await source("src/app/api/purchases/orders/[id]/receive/route.ts");
  assert.ok(receive.includes('capability: "purchase.manage"'), "الاستلام يتطلب صلاحية المشتريات");
  assert.ok(receive.includes("pg_advisory_xact_lock"));
  assert.ok(receive.includes("withIdempotency"));
  assert.ok(receive.includes("prisma.$transaction"));
  assert.ok(receive.includes("resolveBranchReadScope(user, branch.branchId)"), "لا استلام من فرع خارج النطاق");
  const idemStart = receive.indexOf("withIdempotency(tx");
  const scopeStart = receive.indexOf("resolveBranchReadScope(user, branch.branchId)");
  const workStart = receive.indexOf("receivePurchaseOrderTx(tx");
  assert.ok(idemStart > 0 && scopeStart > idemStart && workStart > scopeStart, "الفحص والكتابة داخل القفل/idempotency");

  const core = await source("src/lib/purchase-receipt.ts");
  assert.ok(core.includes("stock.upsert"));
  assert.ok(core.includes("quantity: { increment: item.quantity }"));
  assert.ok(core.includes("stockMovement.createMany"));
  assert.ok(core.includes('type: "PURCHASE" as const'));
  assert.ok(core.includes("receivedQuantity: { increment: quantity }"));
  assert.ok(core.indexOf("planReceipt(") < core.indexOf("stock.upsert"), "التخطيط قبل أي كتابة مخزون");
  assert.ok(!core.includes("prisma."), "النواة لا تكتب خارج المعاملة المُمرَّرة");

  const nav = await source("src/lib/navigation.ts");
  assert.ok(nav.includes('label: "المشتريات"'));
  assert.ok(nav.includes('href: "/suppliers", label: "الموردون", icon:'));
  assert.ok(nav.includes('href: "/purchases/orders", label: "أوامر الشراء", icon:'));
  const sidebar = await source("src/components/layout/SidebarNav.tsx");
  assert.match(sidebar, /<nav className="[^"]*\boverflow-y-auto\b/, "لا كسر تمرير القائمة");

  const form = await source("src/components/documents/DocumentForm.tsx");
  assert.ok(form.includes('kind: "quotation" | "sales-order" | "purchase-order"'));
  assert.ok(form.includes('endpoint = "/api/purchases/orders"'));

  const suppliers = await source("src/app/api/suppliers/route.ts");
  assert.ok(suppliers.includes('capability: "purchase.view"'), "قراءة الموردين تتطلب صلاحية");
  assert.ok(suppliers.includes('capability: "purchase.manage"'), "إضافة الموردين تتطلب صلاحية");
  assert.ok(suppliers.includes('"supplier.create"'), "إنشاء المورد محمي بـ idempotency مقيّد بالعملية");
  const supplierPatch = await source("src/app/api/suppliers/[id]/route.ts");
  assert.ok(supplierPatch.includes("assertOwned(user.tenantId, { supplier: [id] })"));
  assert.ok(supplierPatch.includes("isActive"), "يمكن إيقاف المورد بلا حذف سجله");

  // فواتير المورد: الكميات القابلة للفوترة = المستلم - المفوتر بفاتورة مرحّلة
  const invoiceable = [{
    id: "a", productId: "p", itemName: "صنف أ", itemCode: null, description: null,
    quantity: 10, receivedQuantity: 6, invoicedQuantity: 2,
    unitPrice: 100, discountAmount: 20, taxRate: 0.15,
  }];
  const planned = planSupplierInvoiceLines(invoiceable, [{ purchaseOrderLineId: "a", quantity: 4 }]);
  assert.equal(planned.length, 1);
  assert.equal(planned[0].quantity, 4);
  assert.equal(planned[0].discountAmount, 8, "الخصم يُوزَّع بنسبة الكمية المفوترة");
  await statusOf(
    Promise.resolve().then(() => planSupplierInvoiceLines(invoiceable, [{ purchaseOrderLineId: "a", quantity: 5 }])),
    422,
  );
  await statusOf(
    Promise.resolve().then(() => planSupplierInvoiceLines(invoiceable, [{ purchaseOrderLineId: "unknown", quantity: 1 }])),
    422,
  );
  await statusOf(
    Promise.resolve().then(() => planSupplierInvoiceLines(invoiceable, [
      { purchaseOrderLineId: "a", quantity: 1 }, { purchaseOrderLineId: "a", quantity: 1 },
    ])),
    422,
  );
  assert.ok(invoiceable[0].invoicedQuantity === 2, "الفاتورة الملغاة تحرّر كمياتها عبر الاستعلام لا بتعديل السطر");

  const invoice = { id: "i1", supplierId: "s", status: "POSTED", total: 100 };
  assert.equal(invoiceBalance(invoice, [{ supplierInvoiceId: "i1", status: "POSTED", amount: 40 }]), 60);
  assert.equal(invoiceBalance(invoice, [{ supplierInvoiceId: "i1", status: "CANCELLED", amount: 40 }]), 100);
  const summary = payableSummary("s", [invoice, { ...invoice, id: "i2", status: "CANCELLED" }], [
    { supplierInvoiceId: "i1", status: "POSTED", amount: 40 },
  ]);
  assert.equal(summary.invoiceTotal, 100, "الفاتورة الملغاة لا تدخل إجمالي الذمم");
  assert.equal(summary.paidTotal, 40);
  assert.equal(summary.balance, 60);

  const invoiceCreate = await source("src/app/api/purchases/invoices/route.ts");
  assert.ok(invoiceCreate.includes('capability: "purchase.manage"'));
  assert.ok(invoiceCreate.includes('"supplierInvoice.create"'), "idempotency مقيد باسم العملية");
  assert.ok(invoiceCreate.includes("createSupplierInvoiceTx("));
  assert.ok(!invoiceCreate.includes("stock."), "الفاتورة لا تزيد المخزون");
  const pay = await source("src/app/api/purchases/invoices/[id]/pay/route.ts");
  assert.ok(pay.includes('capability: "accounting.manage"'));
  assert.ok(pay.includes("createVoucherTx(") && pay.includes("supplierInvoiceId: invoice.id"));
  const cancel = await source("src/app/api/purchases/invoices/[id]/cancel/route.ts");
  assert.ok(cancel.includes("cancelSupplierInvoiceTx(") && cancel.includes('"supplierInvoice.cancel"'));
  const payablesRoute = await source("src/app/api/suppliers/[id]/payables/route.ts");
  assert.ok(payablesRoute.includes("payableSummary(") && payablesRoute.includes("invoiceBalance("));

  const schema = await source("prisma/schema.prisma");
  assert.ok(schema.includes("PURCHASE_INVOICE"), "مصدر قيد مستقل لفواتير المورد");
  assert.ok(/supplierInvoiceId\s+String\?\s+@unique\s+@db\.Uuid/.test(schema), "سند دفع واحد لكل فاتورة");
  const apiSource = await source("src/lib/api.ts");
  assert.ok(apiSource.includes("VOUCHER_PAYMENT_EXCEEDS_BALANCE"), "تجاوز الرصيد خطأ صريح");
  assert.ok(nav.includes('href: "/purchases/invoices", label: "فواتير الموردين"'));

  console.log("✅ Purchasing: انتقالات/استلام/فواتير/ذمم/idempotency/ربط واجهة: OK");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
