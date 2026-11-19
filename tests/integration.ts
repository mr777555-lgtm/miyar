import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { issueInvoice } from "../src/lib/zatca";

const prisma = new PrismaClient();

async function main() {
  const tenant = await prisma.tenant.findFirstOrThrow({ where: { vatNumber: "300000000000003" } });
  const branch = await prisma.branch.findFirstOrThrow({ where: { tenantId: tenant.id, code: "MAIN" } });
  const product = await prisma.product.findFirstOrThrow({ where: { tenantId: tenant.id, sku: "SUB-4-2HP" } });
  const before = await prisma.stock.findFirstOrThrow({
    where: { branchId: branch.id, productId: product.id },
  });

  const result = await issueInvoice({
    tenantId: tenant.id,
    branchId: branch.id,
    type: "SIMPLIFIED",
    paymentMethod: "CASH",
    lines: [{
      productId: product.id,
      name: product.nameAr ?? product.name,
      code: product.barcode,
      quantity: 2,
      unitPrice: 15,
      taxRate: 0.15,
    }],
  });

  const invoice = await prisma.invoice.findUniqueOrThrow({
    where: { id: result.invoiceId },
    include: { lines: true, payments: true, journalEntry: { include: { lines: true } } },
  });

  assert.ok(invoice.icv >= 1, "يجب وجود عداد تسلسلي");
  assert.equal(invoice.status, "ISSUED");
  assert.equal(invoice.lines.length, 1);
  assert.equal(Number(invoice.totalIncludingVat), 34.5);
  assert.equal(Number(invoice.vatAmount), 4.5);
  assert.ok(invoice.qrCode);
  assert.ok(invoice.invoiceHash);
  assert.ok(invoice.xmlContent?.includes('name="020"'));
  assert.ok(invoice.journalEntry, "يجب إنشاء قيد آلي");
  assert.equal(invoice.journalEntry.lines.length, 3);

  const after = await prisma.stock.findFirstOrThrow({
    where: { branchId: branch.id, productId: product.id },
  });
  assert.equal(Number(after.quantity), Number(before.quantity) - 2);

  console.log("✅ فاتورة:", invoice.invoiceNumber, "ICV:", invoice.icv);
  console.log("✅ QR (Base64):", invoice.qrCode?.slice(0, 48) + "...");
  console.log("✅ Hash:", invoice.invoiceHash);
  console.log("✅ إجمالي:", Number(invoice.totalIncludingVat), "ضريبة:", Number(invoice.vatAmount));
  console.log("✅ قيد آلي:", invoice.journalEntry.entryNumber, "بـ", invoice.journalEntry.lines.length, "سطور");
  console.log("✅ مخزون:", Number(before.quantity), "→", Number(after.quantity));

  // اختبار انحدار: السعر شامل الضريبة (أسعار المحل) يجب ألا يُضاف فوقه 15% مرتين
  const inclusive = await issueInvoice({
    tenantId: tenant.id,
    branchId: branch.id,
    type: "SIMPLIFIED",
    paymentMethod: "CARD",
    pricesIncludeVat: true,
    lines: [{
      productId: product.id,
      name: product.nameAr ?? product.name,
      quantity: 1,
      unitPrice: 15,
      taxRate: 0.15,
    }],
  });
  const inclusiveInvoice = await prisma.invoice.findUniqueOrThrow({
    where: { id: inclusive.invoiceId },
  });
  assert.equal(Number(inclusiveInvoice.totalIncludingVat), 15, "الإجمالي يجب أن يبقى 15.00");
  assert.equal(Number(inclusiveInvoice.totalExcludingVat), 13.04);
  assert.equal(Number(inclusiveInvoice.vatAmount), 1.96);
  console.log("✅ سعر شامل الضريبة: 13.04 + 1.96 = 15.00 (لا إضافة مزدوجة)");
  console.log("\n🎉 اختبار التكامل نجح");
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
