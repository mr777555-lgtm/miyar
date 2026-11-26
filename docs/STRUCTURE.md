# هيكل المشروع (Folder Structure)

```
zatca-pos/
├── prisma/
│   ├── schema.prisma          ← مخطط قاعدة البيانات (الجداول + حقول ZATCA)
│   ├── seed.ts                ← بيانات تجريبية (مؤسسة، فروع، مستخدمون، حسابات)
│   └── migrations/            ← 15 هجرة SQL مطبَّقة (`prisma migrate deploy`)
│
├── src/
│   ├── app/                   ← Next.js App Router (الصفحات + API)
│   │   ├── (auth)/login/      ← تسجيل الدخول
│   │   ├── (dashboard)/
│   │   │   ├── dashboard/     ← لوحة التحكم الفورية
│   │   │   ├── pos/           ← شاشة نقاط البيع
│   │   │   ├── products/      ← المنتجات والباركود
│   │   │   ├── inventory/     ← المخزون وحركاته
│   │   │   ├── customers/     ← العملاء (أفراد / شركات)
│   │   │   ├── invoices/      ← الفواتير + عرض QR وXML
│   │   │   ├── accounting/
│   │   │   │   ├── accounts/      ← شجرة الحسابات
│   │   │   │   ├── journal/       ← القيود اليومية
│   │   │   │   ├── vouchers/      ← سندات القبض والصرف + طباعة السند
│   │   │   │   ├── cash-statement/← كشف الصندوق/البنك لكل فرع ومستخدم
│   │   │   │   ├── trial-balance/ ← ميزان المراجعة
│   │   │   │   └── tax/           ← الإقرار الضريبي
│   │   │   ├── hr/            ← الموظفون، العقود، الإجازات، الحضور، مسير الرواتب
│   │   │   ├── reports/       ← التقارير
│   │   │   └── settings/      ← الإعدادات + شهادات ZATCA
│   │   ├── api/
│   │   │   ├── auth/[...nextauth]/
│   │   │   ├── products/
│   │   │   ├── inventory/
│   │   │   ├── customers/
│   │   │   ├── hr/                    ← CRUD الموظفين/العقود/الإجازات/الحضور والمسير + CSV
│   │   │   ├── invoices/
│   │   │   │   ├── route.ts       ← إنشاء فاتورة (ICV تسلسلي ذري + QR + Hash)
│   │   │   │   └── [id]/xml/      ← توليد UBL 2.1 XML
│   │   │   ├── zatca/
│   │   │   │   ├── onboarding/    ← طلب شهادة CSID
│   │   │   │   ├── reporting/     ← إبلاغ ZATCA (المرحلة 1)
│   │   │   │   └── clearance/     ← تخليص ZATCA (المرحلة 2)
│   │   │   ├── accounting/
│   │   │   │   ├── cash-statement/ ← كشف النقد/البنك + سياق الفروع والمستخدمين
│   │   │   │   ├── cash-context/   ← اختيارات الكشف داخل الشركة النشطة
│   │   │   │   └── vouchers/       ← إنشاء/إلغاء السندات
│   │   ├── layout.tsx             ← التخطيط العام + RTL + الثيم
│   │   ├── globals.css            ← Tailwind + خطوط عربية
│   │   └── page.tsx               ← إعادة توجيه للوحة/الدخول
│   │
│   ├── components/
│   │   ├── ui/                ← مكوّنات واجهة مشتركة
│   │   ├── layout/            ← الشريط الجانبي والرأس
│   │   ├── pos/               ← سلة المشتريات، الباركود، الدفع
│   │   ├── invoices/          ← معاينة الفاتورة، QR، طابعة A4/حرارية
│   │   ├── accounting/        ← شجرة الحسابات، القيد، السندات، معاينة طباعة السند، ميزان المراجعة
│   │   └── hr/                ← تبويبات وحدة الموارد البشرية
│   │
│   ├── lib/
│   │   ├── prisma.ts          ← Prisma Client Singleton
│   │   ├── auth.ts            ← إعداد NextAuth + الجلسات
│   │   ├── rbac.ts            ← حماية المسارات + فرض المصفوفة (CAPABILITY_DENIED)
│   │   ├── capabilities.ts    ← مفاتيح المصفوفة والافتراضات وتطبيع fail-closed
│   │   ├── roles.ts           ← الأدوار الـ25 وأسماؤها العربية وتراتبيتها
│   │   ├── subscriptions.ts   ← حالة تفعيل الشركة
│   │   ├── tenants.ts         ← نطاق الشركة ووصول المتحكم
│   │   ├── payments/          ← بوابة الدفع المحلية والتفعيل الذري
│   │   ├── hr/                ← حسابات أيام العمل والإجازات والمسير + مخططات الإدخال
│   │   ├── utils.ts           ← دوال مساعدة (clsx + twMerge)
│   │   ├── zatca/
│   │   │   ├── tlv.ts         ← ترميز TLV ثم Base64
│   │   │   ├── qr.ts          ← توليد صورة QR
│   │   │   ├── hash.ts        ← SHA-256 + سلسلة التجزئة
│   │   │   ├── icv.ts         ← عداد تسلسلي ذري
│   │   │   ├── ubl.ts         ← بناء UBL 2.1 XML
│   │   │   ├── sign.ts        ← التوقيع الرقمي / الختم المشفر
│   │   │   └── client.ts      ← عميل بوابة ZATCA
│   │   └── accounting/
│   │       ├── journal.ts       ← توليد القيود الآلية من الفواتير
│   │       ├── voucher-accounts.ts ← تصنيف الحساب صندوق/بنك
│   │       ├── voucher-math.ts  ← ترقيم السندات، سطور القيد، المنطق العكسي
│   │       ├── vouchers.ts      ← إنشاء/إلغاء السند وقيده في معاملة واحدة
│   │       ├── cash-statement.ts ← بناء الكشف + دوال التصنيف والإجماليات
│   │       └── trial-balance.ts
│   │
│   ├── hooks/                 ← React Hooks مخصصة
│   ├── types/                 ← أنواع TypeScript
│   ├── middleware.ts          ← جدار الحماية التطبيقي (headers/CSRF/IP/rate limit)؛ RTL في التخطيط/Tailwind
│   └── validators/            ← مخططات Zod للتحقق
│
├── public/
│   ├── fonts/                 ← خط IBM Plex Sans Arabic
│   └── images/
│
├── docs/
│   ├── STRUCTURE.md           ← هذا الملف
│   ├── DATABASE.md            ← شرح الجداول وحقول ZATCA
│   └── SUBSCRIPTIONS.md       ← التفعيل وبوابة الدفع ومصفوفة الصلاحيات
│
├── .env.example
├── package.json
├── tailwind.config.ts
└── README.md
```

## مبادئ التصميم

1. **متعدد المستأجرين (Multi-Tenant):** كل بيانات المؤسسة معزولة عبر `tenantId`.
2. **صلاحيات صارمة وقابلة للتخصيص:** مصفوفة لكل `(شركة، دور)` يضبطها المتحكم وحده، وتُفرض على مستوى API قبل أي استجابة.
3. **سلامة الفوترة:** `ICV` فريد لكل فرع، `UUID` فريد لكل فاتورة، و`previousHash` يربط السلسلة.
4. **مرن ومجاني:** قاعدة بيانات PostgreSQL محلية افتراضيًا، مع دعم بدائل PostgreSQL المجانية عند الحاجة.
