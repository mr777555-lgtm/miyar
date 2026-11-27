# الاشتراكات وتفعيل الشركات — مِعْيار

## القاعدة الذهبية
- **المتحكم الوحيد** هو `admin@zatca-pos.local` (`isPlatformAdmin = true`)، ويُمنح في الـ seed فقط.
- لا توجد واجهة أو API تمنح أو تسحب صلاحية المتحكم. محاولة تعديلها تُرفض بـ `CANNOT_CHANGE_PLATFORM_ADMIN`.
- المتحكم وحده: إنشاء/تعديل الشركات، بدء طلب الدفع، إتمام التفعيل، إنشاء المستخدمين وتغيير أدوارهم، ضبط مصفوفة الصلاحيات، مركز الأمان.
- مدير الشركة الذي يُنشأ عند التفعيل يعمل داخل شركته فقط، ولا يستطيع تفعيل اشتراكه أو منح الصلاحيات أو تعديل المصفوفة.

> ملاحظة: استُبدلت كلمة «مجاني 100%» بوصف أدق في الواجهة والوثائق، لأن بوابة الدفع أصبحت جزءاً من الطلب. البنية الأساسية تعمل محلياً بلا رسوم افتراضياً.

## مصفوفة الصلاحيات القابلة للتخصيص

- تُخزَّن المصفوفة في جدول `RoleCapability` لكل زوج `(tenantId, role)`، ويديرها **المتحكم وحده** من `/permissions` عبر `GET/PUT/DELETE /api/permissions`.
- عدد المفاتيح 24 صلاحية، معرَّفة في `src/lib/capabilities.ts`: الفوترة، التخليص، عروض الأسعار، أوامر البيع، المنتجات، المخزون، العملاء، المحاسبة، التقارير، الامتثال، إعدادات الشركة، عرض بيانات كل الفروع (`branches.viewAll`)، مكتب التصميم، و`hr.view`/`hr.manage` للموارد البشرية.
- القيم الافتراضية قبل أول ضبط: `ADMIN` كل المفاتيح؛ `EXECUTIVE_MANAGER` كلها عدا `settings.manage` و`zatca.manage`؛ `ACCOUNTANT` مثلها لكن بدون `hr.manage`؛ `HR_MANAGER` يملك `hr.view` و`hr.manage` مع التقارير والامتثال؛ `CASHIER` المبيعات ونقاط البيع والمنتجات والمخزون والعملاء ومكتب التصميم فقط.
- الأسماء المعتمدة 25 دوراً مصدرها `src/lib/roles.ts` (عربي في الواجهة، إنجليزي في DB): `ADMIN`, `EXECUTIVE_MANAGER`, `BRANCH_MANAGER`, `SALES_MANAGER`, `SALES_SUPERVISOR`, `ACCOUNTANT`, `FINANCE_MANAGER`, `OPERATIONS_MANAGER`, `PURCHASING_MANAGER`, `WAREHOUSE_MANAGER`, `QUALITY_MANAGER`, `AUDITOR`, `ENGINEER`, `IT_ADMIN`, `HR_MANAGER`, `CONSULTANT`, `SALES_REP`, `SALESPERSON`, `CASHIER`, `STORE_KEEPER`, `CUSTOMER_SERVICE`, `RECEPTIONIST`, `DELIVERY_PERSON`, `TECHNICIAN`, `INTERN`.
- الأدوار الجديدة تُطبَّق بالقيم الافتراضية مباشرة؛ لا تُنشأ حسابات تجريبية لها تلقائياً. المتحكم ينشئ المستخدمين من `/users` ويضبط المصفوفة لكل دور من `/permissions`. لا دور جديد يملك `zatca.manage` أو `settings.manage` أو `invoices.clearance` افتراضياً عدا `ADMIN`/`ACCOUNTANT` حسب القائمة أعلاه.
- `requireAuth(..., { capability })` يفحص المصفوفة في **كل طلب API**. الرفض يُعيد `CAPABILITY_DENIED` مع HTTP 403 ويُسجَّل حدث أمني في سجل التدقيق. إخفاء روابط القائمة الجانبية مريح للاستخدام فقط، وليس وسيلة حماية.
- المتحكم (`isPlatformAdmin`) معفى من المصفوفة حتى لا يُقفل لنفسه؛ مسارات الشركات والاشتراكات والدفع والمستخدمين ومركز الأمان تبقى حصراً له ولا تُدار كمفاتيح قابلة للتعديل.
- أي مفتاح غير معروف أو قيمة غير `true` تُرفض سياسةً (`fail-closed`)؛ و`DELETE /api/permissions` يُعيد الدور إلى قيمه الافتراضية.
- `pump.use` تتحكم في ظهور رابط مكتب التصميم فقط؛ أداة Streamlit تطبيق منفصل، لذلك لا تُعدّ هذه الصلاحية رقابة مالية.
- سندات القبض والصرف لا تضيف مفاتيح جديدة: العرض عبر `accounting.view`، والإنشاء والإلغاء عبر `accounting.manage`، وكلاهما يُفحص في API قبل أي تعديل.
- كشف الصندوق/البنك وسياق الفروع والمستخدمين يعتمدان على `accounting.view` فقط؛ لا يمنحان قدرة على إنشاء السندات أو تعديلها.

## وحدة الموارد البشرية
- الصفحات تحت `/hr`: سجل الموظفين، العقود، الإجازات، الحضور والانصراف، ومسير الرواتب. العرض يحتاج `hr.view`، وكل تعديل أو حساب أو تصدير يحتاج `hr.manage`؛ كلا الفحصين في API قبل أي عملية.
- جميع السجلات مقيدة بالشركة النشطة؛ الموظف لا يُحذف بل يُوقَف (`INACTIVE`) حتى تبقى بيانات الحضور والمسير.
- يوم الإجازة يُحتسب بأيام العمل (الأحد–الخميس) في السيرفر؛ الإجازة المعتمدة فقط تدخل المسير. الراتب يُقسَّم على أيام عمل الشهر، والبدلات والخصومات تُضاف قبل التصدير.
- تصدير المسير ملف CSV بترميز UTF-8/BOM **فقط**؛ لا يُنشئ قيداً محاسبياً تلقائياً، واعتماد الصرف يبقى بقرار المحاسب. المسير المُصدَّر لا يُعاد حسابه.

## الحالة الافتراضية (بلا مفاتيح)
- `PAYMENT_GATEWAY="mock"`: بوابة محلية لاختبار دورة التفعيل بالكامل.
- لا تحويل مالي، لا اتصال خارجي، لا مفتاح API، لا رسوم.
- `SUBSCRIPTION_PRICE_CENTS="0"` افتراضياً — المبلغ رمزي في واجهة المحاكاة.
- Webhook محمي بتوقيع HMAC-SHA256 (`PAYMENT_WEBHOOK_SECRET` أو `NEXTAUTH_SECRET`).

## التدفق
1. المتحكم ينشئ شركة من `/companies` → تُسجَّل باشتراك `PENDING`.
2. من `/subscription?tenantId=...` ينشئ طلب دفع → `PaymentOrder` بحالة `PENDING`.
3. صفحة `/pay/<reference>` تؤكد الدفع تجريبياً → Webhook موقّع بتوقيع HMAC → `completePayment()`.
4. ذرياً: يُعلَّم الطلب `PAID`، تُنشأ ثلاثة حسابات (`ADMIN`, `ACCOUNTANT`, `CASHIER`) بكلمات مرور عشوائية، تُhash بـ bcrypt، وتُخزَّن بيانات الدخول مشفّرة AES-256-GCM، ويصبح الاشتراك `ACTIVE`.
5. كلمات المرور تظهر مرة واحدة في الواجهة. يمكن للمتحكم لاحقاً تغيير الأدوار أو إيقاف الحسابات من `/users`، وضبط ما يسمح به كل دور من `/permissions`.
6. أي شركة اشتراكها ليس `ACTIVE` (أو انتهت مدته) ممنوعة من كل واجهات البرنامج عبر `requireAuth()`، عدا `/companies` و`/subscription` وواجهات الدفع.

## إضافة مزوّد حقيقي لاحقاً
- نفّذ واجهة `PaymentGateway` في `src/lib/payments/gateway.ts` (createCheckout + verify + sign) وضع المفاتيح في `.env` فقط.
- لا تعتمد على المحاكي في الإنتاج المالي؛ رسوم المزوّد وشروطه وحقول Webhook الخاصة به **غير مؤكدة** هنا وتحتاج مستنداته الرسمية.
- أي قيمة غير `mock` في `PAYMENT_GATEWAY` تُرفض بوضوح الآن (`GATEWAY_NOT_CONFIGURED`) بدل الادعاء بالربط.

## الملفات
- `prisma/schema.prisma` — `Subscription`, `PaymentOrder`, `RoleCapability`, `User.isPlatformAdmin`.
- `prisma/migrations/20261122120000_add_role_capabilities/migration.sql` — جدول المصفوفة.
- `src/lib/subscriptions.ts` — فحص صلاحية الاشتراك.
- `src/lib/capabilities.ts` — المفاتيح الثلاثة والعشرون، الافتراضات، والتطبيع مع سياسة fail-closed.
- `src/lib/rbac.ts` — منع الشركات غير المفعّلة + `requirePlatformAdmin` + فرض `CAPABILITY_DENIED`.
- `src/lib/payments/` — البوابة، التوقيع، والتفعيل الذري.
- `src/app/api/permissions`, `src/app/api/subscriptions`, `src/app/api/payments/*`, `src/app/api/users`.
- `src/app/(dashboard)/permissions`, `src/app/(dashboard)/subscription`, `src/app/(dashboard)/users`, `src/app/pay/[reference]`.
- `tests/payment-smoke.ts`, `tests/capabilities-smoke.ts` — اختبارات التفعيل والمصفوفة.
