import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

/**
 * إعادة ضبط بيانات العرض فقط: تُحذف الفواتير والقيود والحركات والإقرارات،
 * وتُعاد المخزونات والعداد إلى قيم الـ seed. تُبقى المؤسسة والمستخدمون
 * والمنتجات والحسابات كما هي.
 */
async function main() {
  const tenant = await prisma.tenant.findFirstOrThrow({
    where: { vatNumber: "300000000000003" },
  });
  const branch = await prisma.branch.findFirstOrThrow({
    where: { tenantId: tenant.id, code: "MAIN" },
  });

  const result = await prisma.$transaction(async (tx) => {
    const submissions = await tx.invoiceSubmission.deleteMany({ where: { invoice: { tenantId: tenant.id } } });
    const invoices = await tx.invoice.deleteMany({ where: { tenantId: tenant.id } });
    const journalEntries = await tx.journalEntry.deleteMany({ where: { tenantId: tenant.id } });
    const movements = await tx.stockMovement.deleteMany({ where: { tenantId: tenant.id } });
    const declarations = await tx.taxDeclaration.deleteMany({ where: { tenantId: tenant.id } });
    const idempotencyKeys = await tx.idempotencyKey.deleteMany({ where: { tenantId: tenant.id } });
    // أوامر البيع تشير إلى الفواتير وعروض الأسعار → تُحذف بعد الفواتير وقبل العروض
    const salesOrders = await tx.salesOrder.deleteMany({ where: { tenantId: tenant.id } });
    const quotations = await tx.quotation.deleteMany({ where: { tenantId: tenant.id } });

    const stock = await tx.stock.updateMany({
      where: { tenantId: tenant.id, branchId: branch.id },
      data: { quantity: 25, reserved: 0 },
    });
    const counters = await tx.iCVCounter.updateMany({
      where: { tenantId: tenant.id, branchId: branch.id },
      data: { lastValue: 0 },
    });

    return {
      submissions: submissions.count, invoices: invoices.count, journalEntries: journalEntries.count,
      movements: movements.count, declarations: declarations.count, idempotencyKeys: idempotencyKeys.count,
      salesOrders: salesOrders.count, quotations: quotations.count,
      stock: stock.count, counters: counters.count,
    };
  });

  console.log("✅ تمت إعادة ضبط بيانات العرض");
  console.log(`   فواتير: ${result.invoices} | قيود: ${result.journalEntries} | حركات: ${result.movements}`);
  console.log(`   إقرارات: ${result.declarations} | إرسالات: ${result.submissions} | مفاتيح مكررة: ${result.idempotencyKeys}`);
  console.log(`   عروض أسعار: ${result.quotations} | أوامر بيع: ${result.salesOrders}`);
  console.log(`   مخزون مُعاد: ${result.stock} | عدّاد ICV: ${result.counters} → 0`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
