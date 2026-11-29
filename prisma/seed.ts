import { PrismaClient, UserRole, AccountType, AccountNature, CustomerType, ProductUnit } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  // ---------- 1. المؤسسة التجريبية ----------
  const tenant = await prisma.tenant.upsert({
    where: { vatNumber: "300000000000003" },
    update: {
      nameAr: "شركة مِعْيار لخدمات الآبار",
      address: "الدمام، المملكة العربية السعودية",
      city: "الدمام",
      region: "الشرقية",
    },
    create: {
      name: "Miyar Well Services Co.",
      nameAr: "شركة مِعْيار لخدمات الآبار",
      vatNumber: "300000000000003",
      crNumber: "1010123456",
      address: "الدمام، المملكة العربية السعودية",
      city: "الدمام",
      region: "الشرقية",
      country: "SA",
      currency: "SAR",
      vatRate: 0.15,
      status: "ACTIVE",
      zatcaEnvironment: "sandbox",
    },
  });

  // ---------- 2. الفرع الرئيسي ----------
  const branch = await prisma.branch.upsert({
    where: { tenantId_code: { tenantId: tenant.id, code: "MAIN" } },
    update: { nameAr: "الفرع الرئيسي", address: "الدمام" },
    create: {
      tenantId: tenant.id,
      name: "الفرع الرئيسي",
      nameAr: "الفرع الرئيسي",
      code: "MAIN",
      address: "الدمام",
      deviceName: "POS-MAIN-01",
      solutionName: "ZATCA-POS",
      model: "WebPOS",
      serialNumber: "SN-0001",
    },
  });

  // ---------- 3. المستخدمون ----------
  // كل حساب له كلمة مرور مستقلة من البيئة. لا تُشتق كلمة مرور أي دور من دور آخر،
  // وإذا غابت كلمة مرور دور غير إداري فلا يُنشأ حسابه — لا كلمة مرور افتراضية مشتركة.
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  if (!adminPassword) throw new Error("SEED_ADMIN_PASSWORD is required to seed users");
  const users = [
    { email: "admin@zatca-pos.local", name: "المدير", role: UserRole.ADMIN, password: adminPassword },
    { email: "accountant@zatca-pos.local", name: "المحاسب", role: UserRole.ACCOUNTANT, password: process.env.SEED_ACCOUNTANT_PASSWORD },
    { email: "cashier@zatca-pos.local", name: "الكاشير", role: UserRole.CASHIER, password: process.env.SEED_CASHIER_PASSWORD },
  ];

  const seenPasswords = new Set<string>();
  for (const u of users) {
    if (!u.password) {
      console.log(`   ⚠ تم تخطي ${u.email}: لم تُوفَّر كلمة مرور مستقلة في البيئة`);
      continue;
    }
    // bcrypt يستخدم ملحاً عشوائياً، لذا تُنشأ كلمة مرور مختلفة لكل حساب.
    // نتحقق من النص الصريح قبل التجزئة حتى لا تتشارك أدوار مختلفة كلمة واحدة.
    if (seenPasswords.has(u.password)) {
      throw new Error("SEED_PASSWORDS_NOT_DISTINCT — يجب أن تكون كلمات مرور الحسابات مختلفة");
    }
    seenPasswords.add(u.password);
    const passwordHash = await bcrypt.hash(u.password, 12);

    const seeded = await prisma.user.upsert({
      where: { email: u.email },
      // لا تُحدَّث كلمة المرور هنا: إعادة تشغيل seed لا يجب أن تُعطّل كلمات مرور قائمة.
      update: {
        role: u.role,
        branchId: branch.id,
        tenantId: tenant.id,
        isPlatformAdmin: u.email === "admin@zatca-pos.local",
      },
      create: {
        tenantId: tenant.id,
        branchId: branch.id,
        name: u.name,
        email: u.email,
        passwordHash,
        role: u.role,
        isPlatformAdmin: u.email === "admin@zatca-pos.local",
      },
    });
    // عضوية الشركة الأساسية — أساس تبديل الشركة النشطة لاحقاً
    await prisma.userTenant.upsert({
      where: { userId_tenantId: { userId: seeded.id, tenantId: tenant.id } },
      update: { isActive: true },
      create: { userId: seeded.id, tenantId: tenant.id, isActive: true },
    });
  }

  // ---------- 4. عداد الفواتير (ICV) ----------
  await prisma.iCVCounter.upsert({
    where: { tenantId_branchId: { tenantId: tenant.id, branchId: branch.id } },
    update: {},
    create: { tenantId: tenant.id, branchId: branch.id, lastValue: 0 },
  });

  // ---------- 4ب. اشتراك الشركة التجريبية ----------
  // الحسابات الجديدة تُفعَّل عبر الدفع؛ الشركة الأساسية مفعّلة مسبقاً.
  const expiresAt = new Date(Date.now() + 365 * 86_400_000);
  await prisma.subscription.upsert({
    where: { tenantId: tenant.id },
    update: {
      status: "ACTIVE",
      plan: "SEED",
      gateway: "seed",
      startsAt: new Date(),
      expiresAt,
      activatedAt: new Date(),
    },
    create: {
      tenantId: tenant.id,
      status: "ACTIVE",
      plan: "SEED",
      amountCents: 0,
      currency: "SAR",
      gateway: "seed",
      startsAt: new Date(),
      expiresAt,
      activatedAt: new Date(),
    },
  });

  // ---------- 5. شجرة الحسابات الأساسية ----------
  const accounts = [
    { code: "1000", name: "الأصول", nameAr: "الأصول", type: AccountType.ASSET, nature: AccountNature.DEBIT },
    { code: "1100", name: "النقدية", nameAr: "النقدية والبنوك", type: AccountType.ASSET, nature: AccountNature.DEBIT },
    { code: "1200", name: "العملاء", nameAr: "المدينون (العملاء)", type: AccountType.ASSET, nature: AccountNature.DEBIT },
    { code: "1300", name: "المخزون", nameAr: "المخزون", type: AccountType.ASSET, nature: AccountNature.DEBIT },
    { code: "2000", name: "الالتزامات", nameAr: "الالتزامات", type: AccountType.LIABILITY, nature: AccountNature.CREDIT },
    { code: "2100", name: "الموردون", nameAr: "الدائنون (الموردون)", type: AccountType.LIABILITY, nature: AccountNature.CREDIT },
    { code: "2200", name: "ضريبة القيمة المضافة المستحقة", nameAr: "ضريبة القيمة المضافة المستحقة", type: AccountType.LIABILITY, nature: AccountNature.CREDIT },
    { code: "2250", name: "ضريبة القيمة المضافة المدخلات", nameAr: "ضريبة القيمة المضافة المدخلات", type: AccountType.ASSET, nature: AccountNature.DEBIT },
    { code: "3000", name: "حقوق الملكية", nameAr: "حقوق الملكية", type: AccountType.EQUITY, nature: AccountNature.CREDIT },
    { code: "4000", name: "الإيرادات", nameAr: "المبيعات", type: AccountType.REVENUE, nature: AccountNature.CREDIT },
    { code: "5000", name: "المصروفات", nameAr: "المصروفات", type: AccountType.EXPENSE, nature: AccountNature.DEBIT },
  ];

  for (const a of accounts) {
    await prisma.account.upsert({
      where: { tenantId_code: { tenantId: tenant.id, code: a.code } },
      update: {},
      create: { tenantId: tenant.id, ...a, isSystem: true },
    });
  }

  // ---------- 6. فترة مالية ----------
  const year = new Date().getFullYear();
  await prisma.fiscalPeriod.upsert({
    where: { tenantId_name: { tenantId: tenant.id, name: `السنة المالية ${year}` } },
    update: {},
    create: {
      tenantId: tenant.id,
      name: `السنة المالية ${year}`,
      startDate: new Date(`${year}-01-01`),
      endDate: new Date(`${year}-12-31`),
    },
  });

  // ---------- 7. إزالة بيانات العرض القديمة (قهوة/شاي) ----------
  await prisma.product.deleteMany({
    where: { tenantId: tenant.id, sku: { in: ["COFF-001", "TEA-001"] } },
  });
  await prisma.customer.deleteMany({
    where: { tenantId: tenant.id, vatNumber: "300000000000004" },
  });

  // ---------- 8. فئات ومنتجات بيع غطاسات الآبار ----------
  const pumpCategory = await prisma.category.upsert({
    where: { tenantId_code: { tenantId: tenant.id, code: "PUMP" } },
    update: { name: "Submersible Pumps", nameAr: "غطاسات الآبار" },
    create: { tenantId: tenant.id, name: "Submersible Pumps", nameAr: "غطاسات الآبار", code: "PUMP" },
  });
  const accCategory = await prisma.category.upsert({
    where: { tenantId_code: { tenantId: tenant.id, code: "ACC" } },
    update: { name: "Well Accessories", nameAr: "ملحقات الغطاسات" },
    create: { tenantId: tenant.id, name: "Well Accessories", nameAr: "ملحقات الغطاسات", code: "ACC" },
  });

  // الأسعار صافية قبل الضريبة (مناسبة لعروض الأسعار وأوامر البيع B2B)
  const products = [
    {
      name: 'Submersible Pump 4" 2HP', nameAr: "غطاس بئر 4 بوصة 2 حصان",
      sku: "SUB-4-2HP", barcode: "7900000000012", salePrice: 4200, purchasePrice: 3100,
      unit: ProductUnit.PIECE, categoryId: pumpCategory.id,
      description: "مضخة غاطسة من الستانلس ستيل، عمق غمر حتى 80م، تصرف 8م³/ساعة",
    },
    {
      name: 'Submersible Pump 6" 5HP', nameAr: "غطاس بئر 6 بوصة 5 حصان",
      sku: "SUB-6-5HP", barcode: "7900000000029", salePrice: 7800, purchasePrice: 5900,
      unit: ProductUnit.PIECE, categoryId: pumpCategory.id,
      description: "مضخة غاطسة ثلاثية الطور، عمق غمر حتى 120م، تصرف 18م³/ساعة",
    },
    {
      name: 'Submersible Pump 8" 10HP', nameAr: "غطاس بئر 8 بوصة 10 حصان",
      sku: "SUB-8-10HP", barcode: "7900000000036", salePrice: 14500, purchasePrice: 11200,
      unit: ProductUnit.PIECE, categoryId: pumpCategory.id,
      description: "مضخة غاطسة للآبار العميقة، عمق غمر حتى 200م، تصرف 32م³/ساعة",
    },
    {
      name: "3-Phase Control Panel", nameAr: "لوحة تحكم ثلاثي الطور",
      sku: "CTRL-3PH", barcode: "7900000000043", salePrice: 2350, purchasePrice: 1700,
      unit: ProductUnit.PIECE, categoryId: accCategory.id,
      description: "لوحة تحكم مع حماية من الجفاف والجهد الزائد، 380 فولت",
    },
    {
      name: "Submersible Cable 3x6mm", nameAr: "كابل غاطسي 3×6 ملم (لفة 100م)",
      sku: "CAB-3X6", barcode: "7900000000050", salePrice: 1850, purchasePrice: 1350,
      unit: ProductUnit.PIECE, categoryId: accCategory.id,
      description: "كابل نحاسي معزول مقاوم للماء، لفة 100 متر",
    },
    {
      name: 'Discharge Pipe 3" (6m)', nameAr: "أنبوب تفريغ 3 بوصة (6م)",
      sku: "PIPE-3IN", barcode: "7900000000067", salePrice: 640, purchasePrice: 470,
      unit: ProductUnit.PIECE, categoryId: accCategory.id,
      description: "أنبوب PVC ضغط عالي، طول 6 أمتار",
    },
  ];

  for (const p of products) {
    const product = await prisma.product.upsert({
      where: { tenantId_sku: { tenantId: tenant.id, sku: p.sku } },
      update: { ...p, vatRate: 0.15, vatIncluded: false, isActive: true },
      create: { tenantId: tenant.id, vatRate: 0.15, vatIncluded: false, ...p },
    });
    await prisma.stock.upsert({
      where: { branchId_productId: { branchId: branch.id, productId: product.id } },
      update: {},
      create: { tenantId: tenant.id, branchId: branch.id, productId: product.id, quantity: 25, reserved: 0 },
    });
  }

  // ---------- 9. عملاء B2B من شركات خدمات الحفر والآبار ----------
  const customers = [
    {
      name: "Al Ofoq Oil & Gas Co.", nameAr: "شركة الأفق للنفط والغاز",
      vatNumber: "300123456789003", crNumber: "1020304050", phone: "+966500111222",
      address: "الدمام، المملكة العربية السعودية", city: "الدمام", type: CustomerType.BUSINESS,
    },
    {
      name: "Al Raed Well Services", nameAr: "مؤسسة الرائد لخدمات الآبار",
      vatNumber: "300456789012003", crNumber: "1030405060", phone: "+966555222333",
      address: "الجبيل، المملكة العربية السعودية", city: "الجبيل", type: CustomerType.BUSINESS,
    },
    {
      name: "Sahara Drilling Co.", nameAr: "شركة الصحراء للحفر",
      vatNumber: "300789012345003", crNumber: "1040506070", phone: "+966533333444",
      address: "الرياض، المملكة العربية السعودية", city: "الرياض", type: CustomerType.BUSINESS,
    },
    {
      name: "Walk-in Customer", nameAr: "عميل نقدي",
      vatNumber: null, crNumber: null, phone: null,
      address: null, city: null, type: CustomerType.INDIVIDUAL,
    },
  ];

  for (const c of customers) {
    if (!c.vatNumber) {
      const exists = await prisma.customer.findFirst({ where: { tenantId: tenant.id, nameAr: c.nameAr } });
      if (exists) continue;
      await prisma.customer.create({ data: { ...c, tenantId: tenant.id } });
      continue;
    }
    await prisma.customer.upsert({
      where: { tenantId_vatNumber: { tenantId: tenant.id, vatNumber: c.vatNumber } },
      update: { ...c },
      create: { ...c, tenantId: tenant.id },
    });
  }

  console.log("✅ اكتمل Seed — بيانات بيع غطاسات الآبار جاهزة");
  console.log(`   المؤسسة: ${tenant.nameAr} (VAT: ${tenant.vatNumber})`);
  console.log(`   المنتجات: ${products.length} | العملاء: ${customers.length}`);
  console.log("   كلمات المرور: متغيرات منفصلة لكل حساب في البيئة فقط (SEED_ADMIN_PASSWORD / SEED_ACCOUNTANT_PASSWORD / SEED_CASHIER_PASSWORD)");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
