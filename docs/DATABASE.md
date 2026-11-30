# مخطط قاعدة البيانات — شرح الجداول وحقول ZATCA

قاعدة البيانات مبنية على **PostgreSQL** عبر Prisma، بتصميم **متعدد المستأجرين (Multi-Tenant)**:
كل جدول يحمل `tenantId` لضمان عزل بيانات كل مؤسسة عن الأخرى.

---

## 1. جدول المستخدمين والمؤسسة

| الجدول | الغرض | أهم الحقول |
| --- | --- | --- |
| `Tenant` | المؤسسة / المستأجر | `vatNumber` (15 رقمًا، فريد)، `crNumber`، `address`، `vatRate`، `zatcaEnvironment` |
| `Branch` | الفروع / أجهزة POS | `code`، `deviceName`، `solutionName`، `serialNumber` (بيانات جهاز ZATCA) |
| `User` | المستخدمون | `role` (25 دوراً معتمداً — القائمة في `src/lib/roles.ts`)، `branchId`، `passwordHash`، `isPlatformAdmin` (للمتحكم فقط) |
| `RoleCapability` | مصفوفة صلاحيات قابلة للتخصيص لكل `(tenantId, role)` | `capabilities` (JSON)، `updatedById` |
| `Subscription` | حالة تفعيل الشركة | `status`، `expiresAt`، `activatedAt`، `gateway` |
| `PaymentOrder` | طلب دفع تفعيل الشركة | `reference`، `idempotencyKey`، `status`، `credentialsCipher` |
| `AuthAccount` / `AuthSession` / `VerificationToken` | جداول NextAuth | جلسات تسجيل الدخول والمراجع OAuth |

---

## 2. المنتجات والمخزون

| الجدول | الغرض | أهم الحقول |
| --- | --- | --- |
| `Category` | تصنيفات هرمية | `parentId` (شجرة), `code` |
| `Product` | الأصناف | `sku`, `barcode` (فريدين لكل مؤسسة), `salePrice`, `purchasePrice`, `vatRate`, `vatIncluded`, `trackStock` |
| `Stock` | الرصيد لكل فرع | `quantity`, `reserved` — فريد بـ `(branchId, productId)` |
| `StockMovement` | حركات المخزون | `type` (OPENING/PURCHASE/SALE/RETURN/ADJUSTMENT...)، `quantity` موجب للوارد وسالب للصادر |

---

## 3. العملاء (B2C / B2B)

| الجدول | أهم الحقول |
| --- | --- |
| `Customer` | `type` (INDIVIDUAL → فاتورة مبسطة / BUSINESS → فاتورة ضريبية)، `vatNumber`, `crNumber`, `address`, `balance` |

### 3.1 المشتريات (الدفعة 1)

| الجدول | الغرض | أهم الحقول |
| --- | --- | --- |
| `Supplier` | موردون على مستوى الشركة | `vatNumber` فريد لكل شركة عند وجوده، `isActive` |
| `PurchaseOrder` | أمر شراء برقم تسلسلي لكل شركة/سنة | `status` (DRAFT → APPROVED → PARTIALLY_RECEIVED → RECEIVED أو CANCELLED)، `receivedAt` |
| `PurchaseOrderLine` | أصناف الأمر | `quantity`, `receivedQuantity`, `productId` اختياري للأصناف الحرة |
| `SupplierInvoice` | فاتورة مورد من كميات مستلمة فعلية | رقم `SINV` لكل شركة/سنة، `status` (POSTED/CANCELLED)، `supplierInvoiceId` في السند **فريد** |
| `SupplierInvoiceLine` | سطور الفاتورة | تربط `purchaseOrderLineId` بكمية مفوترة؛ لا تتجاوز `receivedQuantity - المفوتر سابقاً` |
| `JournalEntry` | قيد الفاتورة والعكس | `source=PURCHASE_INVOICE`، `supplierInvoiceId`، مدين 1300/5000 + 2250 ودائن 2100 |

الاستلام يزيد `Stock` وينشئ `StockMovement` بنوع `PURCHASE` داخل معاملة واحدة تحت قفل استشاري ومفتاح idempotency. الفاتورة تُنشئ قيداً متوازناً فقط بلا حركة مخزون؛ سند الصرف واحد لكل فاتورة (قيد فريد) يمنع التجاوز، والإلغاء بقيد عكسي بلا حذف. الذمم الدائنة **مشتقة** من الفواتير المرحّلة مطروحاً منها سندات الدفع المرحّلة — لا حقل رصيد يدوي.

### 3.2 الفواتير المتكررة (الدفعة 3)

| الجدول | الغرض | أهم الحقول |
| --- | --- | --- |
| `RecurringInvoiceTemplate` | قالب فاتورة دورية داخل فرع/شركة | `frequency` (WEEKLY/MONTHLY/QUARTERLY/YEARLY)، `intervalCount`، `nextIssueDate`، `endDate`، `maxOccurrences`، `occurrences`؛ حالتا `status` و`approvalStatus` منفصلتان، والقالب الجديد `DRAFT/PENDING` دائماً |
| `RecurringInvoiceLine` | بنود القالب (منتج أو صنف حر) | `productId` اختياري، `quantity`، `unitPrice`، `discountAmount`، `taxRate` |
| `RecurringInvoiceRun` | طلب إصدار لكل استحقاق | `scheduledFor` فريد لكل قالب، `status` (PENDING_APPROVAL/GENERATED/REJECTED/FAILED)، `invoiceId` فريد، `requestedById`/`approvedById` منفصلان لفصل المهام |

الاعتماد حدث مسجّل في `AuditLog` ولا يمكن لمن أنشأ القالب أو طلب الإصدار أن يعتمده (إلا المتحكمPlatform Admin استثناءً مقصوداً للنشر أحادي المستخدم). أي تعديل كامل للقالب يُعيده إلى `DRAFT/PENDING` ويُرفض الطلبات المعلّقة. الفاتورة لا تُصدر إلا عند اعتماد الطلب، عبر `issueInvoice` ذاتها — لا سلسلة ZATCA ولا قيد ولا حركة مخزون مكرّرة. الرفض/الإلغاء لا ينشئان فاتورة، والموعد التالي يتقدّم فقط عند نجاح الإصدار.

### 3.3 التسوية البنكية (الدفعة 4)

| الجدول | الغرض | أهم الحقول |
| --- | --- | --- |
| `BankStatement` | كشف بنك مستورد لفرع/شركة | `branchId` صارم، `accountId` بنكي، `periodFrom/periodTo`، `reference` فريد لكل شركة، `status` (IMPORTED/RECONCILED/CANCELLED)، `importedById` |
| `BankStatementLine` | سطر كشف | `lineNumber` فريد لكل كشف، `bookingDate`، `description`، `amount` موجب للوارد وسالب للصادر، `currency` للعرض فقط، `status` (UNMATCHED/MATCHED/IGNORED)، `matchedVoucherId` **فريد**، `matchedById`، `ignoreReason` |

الاستيراد لا يُنشئ قيداً محاسبياً؛ المقترحات تُحسب من تطابق المبلغ ونافذة 3 أيام والمرجع، ولا تُثبّت شيئاً. المطابقة النهائية تأكيد بشري واحد يربط السطر بسند بنكي `POSTED` من نفس الحساب والفرع، ويمنع استخدام السند لسطرين (`matchedVoucherId @unique`) وفحص المبلغ/التاريخ. الفرق يُسجَّل بسبب عند الإقرار؛ الإقرار والإلغاء يُقفلان الكشف بلا حذف. المسارات كلها تحت `accounting.reconcile` المستقلة مع قفل استشاري,idempotency مقيد بـ`bankStatement.import`، وسجل أحداث تدقيق.

### 3.4 تعدد العملات بأسعار مُثبَّتة (الدفعة 5)

| الجدول | الغرض | أهم الحقول |
| --- | --- | --- |
| `ExchangeRate` | سعر صرف مُثبَّت تُدخله الإدارة يدوياً | `currency` (3 أحرف)، `rateToSar` (عدد الريالات لكل وحدة)، `effectiveDate`، `source` إلزامي، `note`، `isActive`، `createdById`؛ **فريد** لكل `(tenantId, currency, effectiveDate)`؛ لا أسعار seed ولا مصدر خارجي |

على `Quotation` و`SalesOrder` و`Invoice` حقول اللقطة: `documentCurrency` (عملة العرض)، `fxRateToSar`، `fxEffectiveDate`، `fxSource`، `documentTotal` (إجمالي المستند بعملة العرض). حقل `currency` القديم يبقى `SAR` دائماً ويعني **عملة المحاسبة وZATCA**، ولا يُستخدم وحده كتحويل. الخادم يحلّ أحدث سعر `isActive` ساري بتاريخ المستند داخل المعاملة ويحفظ اللقطة؛ تعديل السعر لاحقاً لا يغيّر المستندات السابقة. الفاتورة تُحوَّل أسعارها إلى الريال قبل حساب QR/TLV وUBL 2.1 والقيد، فتظل كلها `SAR`. إيقاف السعر يمنع مستندات جديدة فقط بلا حذف السجل. الجانب المُشتري مؤجّل.

---

## 4. الفواتير — حقول الفوترة الإلكترونية (الأهم)

### جدول `Invoice`

| الحقل | الوصف ZATCA |
| --- | --- |
| `uuid` | معرّف فريد (UUID v4) يُرسل في عنصر `cbc:UUID` داخل XML |
| `icv` | **Invoice Counter Value** — عداد تسلسلي لكل جهاز/فرع، فريد وغير قابل للتكرار (`@@unique([branchId, icv])`) |
| `invoiceNumber` | رقم الفاتورة المحلي للعرض، فريد لكل مؤسسة |
| `type` | `SIMPLIFIED` (B2C) أو `STANDARD` (B2B) + إشعارات الدائن/المدين |
| `status` | DRAFT → ISSUED → REPORTED → CLEARED (أو REJECTED / CANCELLED) |
| `issueDate` / `issueTime` | تاريخ ووقت الإصدار (الحقل 3 في QR بصيغة ISO 8601) |
| `sellerName`, `sellerVatNumber`, `sellerAddress` | بيانات البائع (الحقل 1 و2 في QR) |
| `buyerName`, `buyerVatNumber`, `buyerAddress`, `buyerCrNumber` | بيانات المشتري — إلزامية للفواتير B2B |
| `totalExcludingVat` | المجموع الخاضع للضريبة |
| `vatAmount` | إجمالي الضريبة (الحقل 5 في QR) |
| `totalIncludingVat` | إجمالي الفاتورة (الحقل 4 في QR) |
| `qrCode` | TLV مُرمّز Base64 للحقول الخمسة |
| `invoiceHash` | SHA-256 للـ XML المُوحّد (Canonical XML) |
| `previousHash` | تجزئة الفاتورة السابقة — **سلسلة التجزئة (Hash Chain)** |
| `xmlContent` | ملف UBL 2.1 XML قبل التوقيع |
| `signedXml` | ملف XML بعد إضافة التوقيع الرقمي |
| `digitalSignature` | الختم المشفّر (Cryptographic Stamp) |
| `currency` | **دائماً `SAR`** — عملة القيد وZATCA/UBL؛ لا تتغير بعملة العرض |
| `documentCurrency` | عملة العرض الأصلية إن طُلب المستند بعملة أخرى (بسعر مُثبَّت) |
| `fxRateToSar` / `fxEffectiveDate` / `fxSource` | لقطة السعر المُثبَّت وقت إنشاء المستند — تُحفظ ولا تُعاد كتابتها |
| `documentTotal` | إجمالي المستند بعملة العرض؛ المعادل بالريال محفوظ في `totalIncludingVat` |

### الجداول المرتبطة

| الجدول | الغرض |
| --- | --- |
| `InvoiceLine` | سطور الفاتورة (الكمية، السعر، الخصم، نسبة الضريبة، ضريبة السطر، الإجمالي) |
| `InvoicePayment` | وسائل الدفع (نقدي / بطاقة / تحويل) مع رقم العملية؛ النقدي يُصنَّف صندوقاً والتحويل بنكاً في كشف الحساب، والباقي مستبعد لحين ربطه بحساب |
| `ICVCounter` | عداد ذري: `UPDATE ... SET "lastValue" = "lastValue" + 1 RETURNING "lastValue"` |
| `ZATCACertificate` | شهادة الجهاز `CSID` والمفتاح الخاص والرمز (لكل فرع وبيئة)، مع `createdById` لتتبع من أدخل بيانات الاعتماد؛ يبقى الأثر بعد حذف المستخدم |
| `InvoiceSubmission` | سجل الإرسال: المرحلة (REPORTING / CLEARANCE)، الحالة، الاستجابة، رمز الرفض |

---

## 5. المحاسبة

| الجدول | الغرض |
| --- | --- |
| `Account` | **شجرة الحسابات** — `code` فريد، `parentId` للتسلسل الهرمي، `type` (أصول/التزامات/حقوق/إيرادات/مصروفات)، `nature` (مدين/دائن) |
| `JournalEntry` | **القيود اليومية** — `entryNumber`، `date`، `source` (INVOICE/EXPENSE/PAYMENT/VAT...)، مرتبط بـ `invoiceId` |
| `JournalEntryLine` | سطور القيد (مدين / دائن) — يُشترط تساوي الطرفين |
| `Voucher` | **سند قبض / صرف** (`RECEIPT` / `PAYMENT`) مرتبط بالحساب المالي والحساب المقابل والقيد المحاسبي؛ `accountKind` يفصل الصندوق عن البنك، و`branchId` يربطه بالفرع، حالته `POSTED` أو `CANCELLED` مع قيد عكسي |
| `DocumentCounter` | عدّاد ذري لكل شركة ومفتاح (`RV-2026`, `PV-2026`, `JV-2026`) — يمنع تكرار الأرقام مع الطلبات المتزامنة |
| `FiscalPeriod` | الفترات المالية (ربع سنوي / سنوي) |
| `TaxDeclaration` | **الإقرار الضريبي**: إجمالي المبيعات + ضريبتها، المشتريات + ضريبتها، صافي الضريبة المستحقة `netVatDue` |
| `TaxDeclarationLine` | تفاصيل الإقرار مرتبطة حسابيًا مع شجرة الحسابات |

---

## 6. QR Code — ترميز TLV (Five Fields)

رمز QR يحتوي على 5 حقول بصيغة **TLV** (Tag-Length-Value) ثم يُرمّز كـ **Base64**:

| Tag | الحقل | المصدر في قاعدة البيانات |
| --- | --- | --- |
| `0x01` | اسم البائع | `sellerName` |
| `0x02` | الرقم الضريبي | `sellerVatNumber` |
| `0x03` | وقت وتاريخ الفاتورة (ISO 8601) | `issueDate` + `issueTime` |
| `0x04` | إجمالي الفاتورة | `totalIncludingVat` |
| `0x05` | إجمالي الضريبة | `vatAmount` |

---

## 7. سلسلة التجزئة (Hash Chain)

```
Invoice #1:  hash₁ = SHA256(XML₁),  previousHash = 0 (أو hash أولي)
Invoice #2:  hash₂ = SHA256(XML₂),  previousHash = hash₁
Invoice #3:  hash₃ = SHA256(XML₃),  previousHash = hash₂
```

يتم تمرير `previousHash` داخل عنصر `cbc:PreviousInvoiceHash` في ملف UBL XML،
ويُستخدم في طلبَي التخليص (Clearance) والإبلاغ (Reporting) لضمان سلامة سلسلة الفواتير.

---

## 8. ملاحظات التشغيل المحلي (بلا تكلفة افتراضياً)

- `DATABASE_URL` و`DIRECT_URL` يشيران إلى PostgreSQL المحلي؛ لا حاجة إلى pgbouncer.
- أسرار ZATCA مشفّرة داخل قاعدة البيانات بمفتاح `.env` (`ZATCA_SECRET_ENCRYPTION_KEY`) دون خدمة مدفوعة.
- لا يوجد نشر سحابي أو استضافة مدفوعة مطلوبة.
- فهرسة `@@index([tenantId, issueDate])` و`@@index([tenantId, status])` لتسريع لوحة التحكم.
