# بحث التطوير — مِعْيار (21 نوفمبر 2026)

> الغرض: تحويل البحث في المصادر العالمية إلى **قرارات تطوير محلية**، لا نسخ منتجات أخرى.
> القيود الثابتة: محلي 100%، بلا نشر ولا remote، وبتكلفة تشغيل صفرية افتراضياً مع بوابة دفع محلية لتفعيل الشركات، وامتثال ZATCA هدفٌ قبل أي ادعاء رسمي.
> كل رقم أو بند لم يتوفر له نص رسمي مجاني يُوسَم بـ **«غير مؤكد — راجع الجهة المختصة (AHJ)»**.

## منهجية البحث

1. سؤال محدد لكل مسار (توقيع؟ محرك؟ طابور؟ منافسون؟).
2. هرم مصادر: جهات رسمية ← وثائق منتجات ← مشاريع مفتوحة المصدر ← تجارب مستخدمين.
3. استخراج «نمط/معادلة/فجوة» لا كود؛ وتوثيق الرابط وتاريخ الوصول.
4. مصفوفة فجوات ثم أولويات `P0/P1/P2` في `docs/ROADMAP.md`.
5. تنفيذ في مسار محلي، اختبارات آلية، التزام محلي بلا push.

---

## 1. ZATCA والتوقيع الرقمي

> **تحذير حاكم:** نجاح أداة التحقق (SDK) **لا يعني** اعتماد ZATCA للفاتورة. لا يُقال «مِعْيار متوافق مع ZATCA للإنتاج» قبل اجتياز sandbox فعلي (Compliance CSID → 6 مستندات → Production CSID → اختبار Clearance/Reporting).

### 1.1 المصادر

| المصدر | الرابط | النوع | ما استُشهد به |
| --- | --- | --- | --- |
| ZATCA — مواصفات الفاتورة | https://zatca.gov.sa/en/E-Invoicing/SystemsDevelopers/Pages/E-Invoice-specifications.aspx | رسمي | فهرس الوثائق المعتمدة |
| ZATCA — متطلبات الأمان v1.2 | https://zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20230519_ZATCA_Electronic_Invoice_Security_Features_Implementation_Standards_vF.pdf | رسمي (الأهم) | QR، XAdES، C14N11، CSID، الخوارزميات |
| ZATCA — معيار XML v1.2 | https://zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20230519_ZATCA_Electronic_Invoice_XML_Implementation_Standard_%20vF.pdf | رسمي | قواعد BR-KSA، حقول UBL، رموز نوع المستند |
| ZATCA — معجم البيانات vF (XLSX) | https://zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20230519_EInvoice_Data_Dictionary%20vF.xlsx | رسمي | مصفوفة الحقول M/C/O ومثال توضيحي (غير موثوق تشفيرياً) |
| ZATCA — دليل QR (2021) | https://zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/QRCodeCreation.pdf | رسمي | 5 حقول أولية، حد 500 حرف (تجاوزه v1.2 بـ 700) |
| ZATCA — تحميل SDK | https://zatca.gov.sa/en/E-Invoicing/SystemsDevelopers/ComplianceEnablementToolbox/Pages/DownloadSDK.aspx | رسمي | أوامر `fatoorah` وتناقض المنحنى secp256k1 |
| W3C — Canonical XML 1.1 | https://www.w3.org/TR/xml-c14n11/ | رسمي (W3C) | التطبيع المطلوب (Inclusive 1.1) |
| OASIS — UBL 2.1 | https://docs.oasis-open.org/ubl/UBL-2.1.html | رسمي (OASIS) | مخطط XML الأساسي |
| بوابات fatoora/sandbox/developer | — | رسمي لكن SPA غير مقروء آلياً | تفاصيل الأزرار/JSON **غير مؤكدة** |

### 1.2 المتطلبات الدقيقة

**QR (TLV → Base64 → صورة):** الوسم = بايت، الطول = بايت واحد يمثل طول بايتات UTF-8، لا فواصل ولا حشو. الحد الأقصى **700 حرف** في v1.2. الوسوم: `1` اسم البائع، `2` الرقم الضريبي، `3` الطابع الزمني ISO 8601، `4` الإجمالي شامل الضريبة (BT-112)، `5` إجمالي الضريبة (BT-110)، `6` تجزئة XML (32 بايت خام ثم Base64 للعرض)، `7` توقيع ECDSA للتجزئة، `8` المفتاح العام، `9` ختم بوابة ZATCA على مفتاح الحل — **للمبسطة فقط** ويُكتسب أثناء onboarding.

**UBL 2.1:** إلزامي للطرفين `ProfileID`، `ID`، `UUID`، التاريخ/الوقت، `InvoiceTypeCode` + `@name`، العملة، ICV، PIH، QR، التوقيع، بيانات البائع وعنوانه، المجاميع، TaxSubtotal، وأصناف السطر. المشتري: الاسم إلزامي لـ B2B، وعنوانه إلزامي له ويكون اختيارياً للمبسط (إلزامي مع VATEX-SA-EDU/HEA). رموز النوع: `388/01` ضريبية، `388/02` مبسطة، `383` خصم، `381` دائن، `386` دفعة مقدّمة؛ بنية `@name` هي `NNPNESB` والـ self-billing ممنوع (BR-KSA-07).

**Clearance مقابل Reporting:** B2B يُرسل في الوقت الفعلي ويُختم قبل تسليمه للعميل؛ B2C مبسط يُبلَّغ خلال **≤24 ساعة** ويُسمح بالدفعات. القرار التنفيذي يشترط اتصالاً مشفراً وطابوراً محلياً وأرشفة قابلة للتصدير بدون اتصال.

**ICV / PIH / UUID:** UUID إلزامي 128-بت بحروف وأرقام وشرطات فقط (BR-KSA-03). ICV أرقام فقط ومتسلسل لكل جهاز (BR-KSA-33/34). PIH = تجزئة الفاتورة السابقة بعد إزالة `UBLExtensions` و`AdditionalDocumentReference[ID=QR]` و`cac:Signature` ثم C14N11 ثم SHA-256 ثم Base64 (BR-KSA-26). **فخ ترميز:** بذرة السلسلة `NWZlY2Vi…` هي `base64(hex(sha256("0")))` (88 حرفاً)، بينما `ds:DigestValue` والوسم 6 يحملان `base64(raw digest)` (44 حرفاً). خلط الترميزين يسبب رفضاً صامتاً من الفاتورة الثانية؛ ترميز الحلقات التالية **غير مؤكد** ويحتاج sandbox.

**CSID/onboarding:** Enroll new EGS → CSR → Technical CA → تنزيل CSID وتثبيت المفتاح → تجديد قبل الانتهاء (حتى 60 شهراً) → إلغاء عند فقدان المفتاح. حقول CSR تشمل `C=SA`, `OU`, `O`, `CN`, `serialNumber`, `UID` (VAT)، وامتداد `certificateTemplateName` بقيم تختلف حسب البيئة (`TSTZATCA-Code-Signing` للـ sandbox). أسماء أزرار البوابة وصيغة JSON للرد **غير مؤكدة**.

### 1.2.1 تسجيل كل شركة على حدة (تطبيق محلي)

- التسجيل الضريبي خاص بالشركة (`Tenant`) لا بالتطبيق: `vatNumber` فريد، ولكل شركة `crNumber` وعنوان
  وبيئة ZATCA وتاريخ تسجيل مستقل. الفروع (`Branch`) تتشارك نفس الرقم الضريبي، لكن لكل جهاز/فرع
  شهادة CSID خاصة (`@@unique([tenantId, branchId, environment])`) — وهذا مطابق لمنطق EGS لدى ZATCA.
- التبديل بين الشركات في مِعْيار يعتمد على عضوية `UserTenant`، ويُخزَّن في JWT كـ `activeTenantId`؛
  `requireAuth()` يعيد التحقق من العضوية وحالة الشركة في كل طلب، ثم يعمل على الشركة النشطة.
- CSR المولَّد محلياً (`src/lib/zatca/csr.ts`) يستخدم الحقول الستة الواردة أعلاه + امتداد
  `certificateTemplateName`. القيم والمنحنى ما زالت **غير مؤكدة** حتى تُقارن بعيّنات SDK/sandbox،
  لذلك لا يُقدَّم كدليل امتثال — فقط كأتمتة لخطوة تحضيرية كانت تُدخل يدوياً.
- المصادر: نفس مصادر القسم 1.1 (دليل ZATCA التفصيلي وFAQ) + قرارات التصميم المحلية في
  [`ZATCA.md`](ZATCA.md). لم يُضف مصدر مدفوع أو خدمة خارجية.

### 1.3 التوقيع — الفجوة الجوهرية

التوقيع الحالي في `src/lib/zatca/sign.ts` هو **RSA-SHA256 XMLDSig** بتطبيع تقريبي — **غير مطابق** للمطلوب:

```
CanonicalizationMethod : http://www.w3.org/2006/12/xml-c14n11   (Inclusive 1.1، لا exclusive ولا 1.0)
SignatureMethod        : http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256
DigestMethod           : http://www.w3.org/2001/04/xmlenc#sha256
Transform (XPath)      : http://www.w3.org/TR/1999/REC-xpath-19991116
XPaths استبعاد         : not(//ancestor-or-self::ext:UBLExtensions)
                         not(//ancestor-or-self::cac:Signature)
                         not(//ancestor-or-self::cac:AdditionalDocumentReference[cbc:ID='QR'])
ExtensionURI           : urn:oasis:names:specification:ubl:dsig:enveloped:xades
SignatureInformation ID: urn:oasis:names:specification:ubl:signature:1
ReferencedSignatureID  : urn:oasis:names:specification:ubl:signature:Invoice
```

البنية المطلوبة (XAdES **B-B**، enveloped داخل `ext:UBLExtensions`):

```
ds:Signature
├─ ds:SignedInfo
│  ├─ CanonicalizationMethod + SignatureMethod (ECDSA-SHA256)
│  ├─ Reference #1 URI=""  → 3× XPath + c14n11 + SHA-256  (DigestValue = QR وسم 6)
│  └─ Reference #2 URI="#xadesSignedProperties" → SHA-256
├─ ds:SignatureValue = ECDSA على SignedInfo المُوحّدة (QR وسم 7)
├─ ds:KeyInfo/X509Data/X509Certificate (السلسلة كاملة حتى trust anchor)
└─ ds:Object/xades:QualifyingProperties/xades:SignedProperties
   ├─ SigningTime
   ├─ SigningCertificateV2  (إلزامي، وليس SigningCertificate القديم)
   ├─ SignaturePolicyIdentifier
   └─ DataObjectFormat @ObjectReference → Reference #1، MimeType=text/xml
```

**نقاط تحتاج حسمًا في sandbox (لا تُقرر بالتخمين):**
- المنحنى: وثيقة الأمان تقول P-256، ودليل SDK يقول `secp256k1`؛ المواءمة العملية مع عيّنات SDK ثم التحقق. **غير مؤكد**.
- مثال Data Dictionary يستخدم `SigningCertificate` (v1.3.2) وشهادة RSA و`Type` مختلفاً للمرجع الثاني — **لا يُعدّ مرجعاً تشفيرياً**؛ يُعتمد نص وثيقة الأمان v1.2.
- `ProfileID` للـ B2B: مكتبات غير رسمية تقول إن عيّنات SDK تضع `reporting:1.0` للجميع — **غير مؤكد**.
- لا تجميل XML (pretty-print) بعد التوقيع؛ إخراج البايتات الموقّعة كما هي.

### 1.4 Sandbox ونماذج OSS

أوامر SDK الرسمية: `fatoorah validatexml -f Invoice.xml`، `validateqr -qr <BASE64>`، `generatehash -f`، `generate -f … -x|-q`. مسار الاعتماد: تنزيل SDK → onboarding → CSR → **Compliance CSID** → اختبار 6 أنواع مستند (Standard/CN/DN + Simplified/CN/DN) → **Production CSID** → اختبار Clearance/Reporting.

مشاريع MIT أجنبية (`saleh7/php-zatca-xml`، `khaledhajsalem/zatca-php`، `zatca-xml-ts`، `matheel-zatca`...) تُستخدم **كمرجع مقارن فقط**: إحداها تعترف بـ C14N 1.0 وغياب `SignaturePolicyIdentifier`، وادعاءات «Production» من أصحابها ليست دليلاً. **لا يُنقل كودها** إلى مشروع MIT قبل مراجعة الترخيص والاختبار.

### 1.5 جدول الفجوات والإجراءات

| الفجوة | الأثر | الأولوية | الإجراء |
| --- | --- | --- | --- |
| RSA-SHA256 بدل **ECDSA-SHA256 XAdES B-B** | رفض قاطع | P0 | استبدال كتلة التوقيع وبناء `SignedProperties` كاملة |
| canonicalization تقريبي بدل **C14N 1.1** | تجزئة خاطئة | P0 | اعتماد `http://www.w3.org/2006/12/xml-c14n11` |
| فخ ترميز PIH (hex مقابل raw) | رفض صامت من الفاتورة الثانية | P0 | تثبيت البذرة واختبار الحلقات في sandbox |
| تعارض P-256 / secp256k1 | CSID غير مطابق | P0 | مطابقة عيّنات SDK ثم تأكيد sandbox |
| غياب `SigningCertificateV2` و`SignaturePolicyIdentifier` | رفض التحقق | P0 | إضافتهما وفق v1.2 لا وفق مثال المعجم |
| الوسوم 6–9 وحد 700 في QR | رفض QR | P0 | 6=base64(raw 32B)، 7=نص التوقيع، 8=بايتات المفتاح، 9=ختم ZATCA للمبسط |
| `ProfileID` وصيغة رد ZATCA | رفض قواعد/سوء معالجة | P1 | تحقق من Developer Portal وSDK |
| مسار 24 ساعة/onboarding/CSID | مخالفة نظامية | P1 | طابور + مؤقت + CSR + تجديد + أرشفة |
| دمج أوامر `fatoorah` في CI | غياب دليل امتثال | P1 | تحقق آلي محلي قبل أي sandbox |
| الاعتماد على OSS دون تدقيق | مخاطرة قانونية | P2 | مراجعة الترخيص والكود قبل الدمج |
| النسخة العربية عند الخلاف | سوء تفسير | P2 | العربية هي المرجع الرسمي |

---

## 2. محرك التصميم الهندسي

### 2.1 المصادر

| المصدر | الرابط | النوع | ما استُشهد به |
| --- | --- | --- | --- |
| Colebrook (1939) | https://doi.org/10.1680/ijoti.1939.13150 | ورقة أصلية (نص مدفوع) | المعادلة الضمنية لعامل الاحتكاك |
| Colebrook & White (1937) | https://doi.org/10.1098/rspa.1937.0150 | Royal Society | الأساس التاريخي للخشونة و`Re` |
| Darcy friction factor formulae | https://en.wikipedia.org/wiki/Darcy_friction_factor_formulae | CC BY-SA 4.0 | Colebrook، Swamee–Jain، منحنى Moody، تحذير Darcy/Fanning |
| Darcy–Weisbach equation | https://en.wikipedia.org/wiki/Darcy%E2%80%93Weisbach_equation | CC BY-SA 4.0 | `h_f = f(L/D)v²/(2g)`، `f=64/Re` |
| Hazen–Williams equation | https://en.wikipedia.org/wiki/Hazen%E2%80%93Williams_equation | CC BY-SA 4.0 | صيغة SI، قيم `C`، قيود الحرارة/اللزوجة |
| Net positive suction head | https://en.wikipedia.org/wiki/Net_positive_suction_head | CC BY-SA 4.0 | صيغة `NPSHa`، مفهوم `NPSH3` |
| Affinity laws | https://en.wikipedia.org/wiki/Affinity_laws | CC BY-SA 4.0 | `Q∝n`، `H∝n²`، `P∝n³` مع تحذير المدى |
| IEC 60364 / Webstore | https://webstore.iec.ch/searchform&q=60364 | معيار رسمي مدفوع | طرق التمديد، التجميع، الحرارة — **غير مؤكد** نصّاً |
| NFPA 70 (NEC) 310 / 430.52 | https://www.nfpa.org/codes-and-standards/nfpa-70-standard-development/70 | معيار رسمي مدفوع | السعة وقواعد القاطع — **غير مؤكد** |
| Water (data page) | https://en.wikipedia.org/wiki/Water_(data_page) | CC BY-SA 4.0 | `ρ≈998.2 kg/m³` و`p_v≈2.336 kPa` عند 20°م |
| كتالوجات Grundfos/Wilo/Xylem/Franklin | صفحات المصنّعين | محمية بحقوق النشر | منحنيات `H–Q` و`NPSHr` — **غير مؤكد**؛ نقل المنهجية فقط |

### 2.2 ما تؤكده المراجع في المحرك الحالي

- **Colebrook التكراري** بدل Swamee–Jain: عند `Re=10⁵` و`ε/D=0.001` أعاد `f=0.022175` (طرفا المعادلة `6.71534` مقابل `6.71542`).
- **Darcy–Weisbach** مع فصل فقد الأساس عن التركيبات: مثال `14.3076 + 0.1121 = 14.4198 م`.
- **TDH الكامل** أعاد `429 م` للمثال المعياري، واختيار `sp5A-52` / `10 حصان` / `16 مم²` بهبوط `2.6002%`.
- **تخفيض السعة** (حرارة/تجميع) ثم **هبوط الجهد** بصيغة phasor: `amp_der=78 A`، `R=0.4094 Ω`، `X=0.0296 Ω`.
- خصائص الماء مطابقة للمرجع عند 20°م (`998.2` مقابل `998.2071`).

### 2.3 فجوات تحتاج تحذيراً صريحاً (طُبّقت في `app.py` كـ `P0`)

| الافتراض | الخطر | التحذير المضاف |
| --- | --- | --- |
| لا حساب `NPSHa` | تجويف المضخة | أدرج `NPSHr` من كتالوج المصنّع |
| استيفاء خطي من 3 نقاط | تنبؤ خارج النطاق | لا تنبؤ خارج النطاق المدخل |
| خشونة اسمية و`K` موحّد | تقادم/ترسبات | قيمة تقريبية |
| المقاومة عند 20°م | هبوط أعلى عند التشغيل | الحد المعتمد غير مؤكد |
| قاطع `1.25×I` | تيار الإقلاع غير ممثّل | راجع منحنى الرحلة |
| حد 15 حصان | يعتمد على قطر البئر | راجع مواصفة المصنّع |
| جداول السعة/الهبوط | معايير مدفوعة | راجع النسخة المعتمدة/AHJ |

### 2.4 إجراءات

- **P0 (منفّذ):** تحذيرات الافتراضات في كل تقرير + إشعار «أداة تقدير أولية» + اختبار انحدار ذهبي (`TDH=429`، `drop=2.6002%`).
- **P1:** وحدة `NPSHa` مع ضغط بخار حسب الحرارة وحقل `NPSHr`؛ توحيد منطق التخفيض بين مساري الكهرباء والغطاس؛ حساب `R` عند 70°م؛ رفع نقاط المنحنى إلى ≥5 ومنع التخمين الصامت؛ قوانين Affinity؛ جدول `K` قابل للتحرير؛ cross-check بـ Hazen–Williams؛ توحيد ثابتَي الكثافة.
- **P2:** قصر الدائرة، حلقة العطل الأرضي، حماية الجفاف، هبوط الإقلاع، جدول حساسية وتصدير بالمراجع.

**تحذير حقوق النشر:** يُسمح بالمنهجية والمعادلات المنشورة فقط. **يُمنع نسخ جداول السعة أو منحنيات `H–Q`/`NPSHr` المحمية** داخل المشروع؛ تُدخل بيانات الكتالوج من المستخدم أو ملف مرخّص محلياً.

---

## 3. تجربة POS والطابور غير المتصل

### 3.1 المصادر

| المصدر | الرابط | النوع | ما استُشهد به |
| --- | --- | --- | --- |
| Odoo 20 — Offline POS workflow | https://www.odoo.com/documentation/20.0/applications/sales/point_of_sale/use.html#offline-pos | وثائق رسمية | جلسة تُحمّل بيانات أساسية، طابور طلبات، تحذير من إغلاق المتصفح قبل المزامنة |
| Odoo 20 — Offline mode | https://www.odoo.com/documentation/20.0/applications/general/offline_mode.html | وثائق رسمية | «انقطاع قصير الأمد» فقط، مؤشر `Working offline`، إجراء `Discard offline changes` صريح |
| Odoo 20 — Barcodes / scanner setup | https://www.odoo.com/documentation/20.0/applications/sales/point_of_sale/shop.html#barcodes · https://www.odoo.com/documentation/20.0/applications/inventory_and_mrp/barcode/setup/hardware.html | وثائق رسمية | الماسح يضيف المنتج للسلة؛ إعداد Keyboard wedge |
| Odoo 20 — Receipts / POS invoices | https://www.odoo.com/documentation/20.0/applications/sales/point_of_sale/use/receipts.html · https://www.odoo.com/documentation/20.0/applications/sales/point_of_sale/use/pos_invoices.html | وثائق رسمية | طباعة تلقائية وإعادة طباعة من سجل ثابت؛ الفاتورة بعد الدفع |
| ZATCA Detailed Guideline v2 | https://zatca.gov.sa/en/E-Invoicing/Introduction/Documents/E-Invoicing_Detailed__Guideline.pdf | وثيقة حكومية رسمية | مبسط يُبلَّغ خلال 24 ساعة؛ B2B بتخليص فوري؛ XML هو وسيط الإرسال؛ منع تعديل/حذف الفواتير والسجلات |
| ZATCA FAQ | https://zatca.gov.sa/en/E-Invoicing/Introduction/Documents/FAQ.pdf | وثيقة حكومية رسمية | طباعة المبسط، عدم تعديل فاتورة بعد إصدارها، الحاجة للاتصال |
| GS1 — EAN/UPC وCheck Digits | https://www.gs1.org/standards/barcodes/ean-upc · https://www.gs1.org/standards/check-digits | موقع رسمي | تحقق رقم التحقق قبل ربط الباركود بمنتج |
| Microsoft — Bar code scanner | https://learn.microsoft.com/en-us/windows-hardware/drivers/hid/bar-code-scanner | وثائق رسمية | Keyboard wedge يُدخل البيانات كنص مكتوب |
| Workbox Background Sync | https://developer.chrome.com/docs/workbox/modules/workbox-background-sync/ | وثائق رسمية | حفظ الطلبات الفاشلة في IndexedDB وإعادتها؛ `fetchDidFail` يلتقط أخطاء الشبكة فقط لا 4xx/5xx |
| MDN — IndexedDB / Service Worker | https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API · https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API | محتوى MDN | تخزين معاملاتي same-origin؛ اعتراض fetch في سياق آمن (HTTPS/localhost) |
| RxDB — Conflict handling | https://rxdb.info/conflict-handling.html | وثائق مشروع | CRDT لا يصلح للقرارات المجالية/البشرية؛ لا دمج تلقائي لمحتوى فاتورة |
| Arabic ESC/POS thermal printing | https://rawaerp.github.io/arabic-escpos-thermal-printing/ | مصدر هندسي/vendor — **أقل ثقة** | shaping + bidi + raster 576 نقطة لطابعة 80mm، دفعات 128 سطرًا؛ **يُختبر ميدانياً قبل الاعتماد** |
| تراخيص المرجع | Odoo `LGPLv3` · Dolibarr/ERPNext `GPL-3.0` · Invoice Ninja `ELv2` · Akaunting `BUSL 1.1` | رخص رسمية | أفكار وتصميم فقط؛ **لا يُنقل كودها إلى MIT** |

### 3.2 الأنماط المعتمدة

1. **Offline جسر قصير الأمد**: طابور محلي + مزامنة عند الاتصال، لا تشغيل دائم دون خادم (Odoo [1][2]).
2. **Outbox في IndexedDB** مع `idempotencyKey` فريد، وحالات `pending | syncing | synced | failed | discarded`، و`createdAt / attempts / lastError / dueAt`؛ إعادة محاولة بتراجع، مع **تمييز فشل الشبكة عن 4xx/5xx** (Workbox [19]) — لا حذف الحمولة بعد خطأ HTTP دون قرار مجالي.
3. **Idempotency على الخادم أولاً**: قيد `UNIQUE(tenantId, key)` وإرجاع **نفس نتيجة الفاتورة الأصلية** عند التكرار (منع ازدواج مالي وإرسالي).
4. **لا CRDT للفواتير**: التعارض يُعرض كـ«استثناء مزامنة» للمحاسب/المدير، لا دمج صامت [22].
5. **حظر صريح لما لا يعمل offline**: B2B (تخليص فوري)، تسجيل عميل جديد، مخزون لحظي، طرفية بطاقة خارجية؛ المبسط B2C فقط مع عدّاد تنازلي حتى 24 ساعة [14][15].
6. **فصل المستندات**: `XML` للإرسال إلى FATOORA ≠ `PDF/A4` للأرشيف ≠ `80mm` لإيصال العميل. حالة «طُبع» ليست حالة «أُرسل».
7. **QR من بيانات نهائية فقط** بعد الإصدار/التخليص؛ إعادة الطباعة من سجل ثابت مرتبط بـ `invoice_id` مع تسجيل من أعاد الطباعة [5][15].
8. **باركود**: Keyboard wedge مع تركيز الحقل عند بدء الجلسة وبعد كل عملية، Enter للإضافة، زيادة الكمية عند تكرار المسح، تحقق GS1، رسالة «باركود غير معروف» [3][4][16][17][18].
9. **طباعة عربية حرارية**: إعداد shaping/bidi/raster على المضيف ثم `GS v 0` بدفعات؛ مصدر التفاصيل أقل ثقة فيُعامل كتوصية ميدانية [23].
10. **الفواتير غير قابلة للتعديل بعد الإصدار**؛ أي تصحيح عبر إشعارات دائن/مدين مرتبطة [14][15].

### 3.3 فجوات مِعْيار — حالة فعلية من قراءة الكود

| المجال | الحالة الحالية | الفجوة | الأولوية |
| --- | --- | --- | --- |
| Idempotency | `@@unique([tenantId, key])` في نموذج `IdempotencyKey`، و`POST /api/invoices` يُرجع النتيجة المحفوظة عبر `withIdempotency` | **لا فجوة P0** — مُطبّق بشكل صحيح | ✅ |
| منع تعديل الفاتورة | لا يوجد `PATCH/DELETE /api/invoices/[id]` (فقط `[id]/xml`) | لا حماية على مستوى قاعدة البيانات ضد التعديل المباشر؛ سجل تدقيق append-only غير موجود | P1 |
| B2B offline | شاشة POS تفرض `type: "SIMPLIFIED"` (`pos/page.tsx:227`) | لا رسالة صريحة تمنع B2B ولا فحص عند أي مسار إصدار مستقبلي | P0 |
| مؤشر الاتصال | شارة «متصل / بدون اتصال» موجودة (`pos/page.tsx:277-279`) | لا عدّاد للفواتير المستحقة خلال 24 ساعة ولا تنبيه قبلها | P0 |
| حالات الطابور | طابور + مزامنة يدوية/تلقائية موجودة (`pos/page.tsx:129-158, 353-369`) | الحالات والمحاولات و`lastError` و`dueAt` غير ممثلة؛ الفشل يُوقف الترتيب بلا تفسير للمستخدم | P0 |
| QR لحظة البيع | لا يظهر إلا بعد عودة الاتصال والمزامنة (`pos/page.tsx:149, 195-198, 244`) | إيصال العميل عند البيع بدون اتصال لا يحتوي QR نهائياً | P0 |
| فصل PRINTED/SENT/CLEARED | رابط تحميل XML موجود (`pos/page.tsx:377-382`) | لا زر طباعة ولا حالات منفصلة للطباعة والإرسال والتخليص في POS | P0 |
| الباركود | بحث بالاسم/الباركود + Enter + اختصار `/` موجود (`pos/page.tsx:160-165, 209-218`) | تحقق GS1، تمييز المسح المكرر السريع، ورسالة «غير معروف» صريحة غير موجودة | P1 |
| Arabic raster 80mm | طباعة A4 و80mm موجودة في النظام | لم يُتحقق من shaping/bidi/raster في شاشة POS؛ يُفحص ميدانياً ولا يُغيّر إن كانت النتائج مقروءة | P1 (إن ظهر تشويه) |
| Service Worker/PWA | غير موجود في POS | إعادة تشغيل بعد مغادرة الصفحة غير متاحة | P2 |

### 3.4 إجراءات

- **P0:** حظر B2B صريح + عدّاد 24 ساعة وتنبيه؛ حالات الطابور (`pending/syncing/synced/failed`) مع المحاولات والخطأ و`dueAt`؛ فصل حالات `PRINTED / QUEUED / SENT_TO_FATOORA / CLEARED`؛ منع تعديل الفاتورة المُصدرة (لا توجد API أصلاً — يُوثّق ويُختبر)؛ تمييز فشل الشبكة عن 4xx/5xx.
- **P1:** فهرسة باركود محلية + تحقق GS1 + زيادة الكمية عند التكرار؛ طابور طباعة لكل طابعة بلا fallback صامت؛ شاشة استثناءات للمحاسب؛ مصفوفة صلاحيات قابلة للتخصيص للكاشير وغيره ✅؛ تحذير «لا تغلق المتصفح قبل المزامنة».
- **P2:** PWA/Service Worker؛ قياس زمن المسح ونسبة إعادة الطباعة وفشل المزامنة؛ وضع تدريب للكاشير.

---

## 4. مصفوفة المنافسين

### 4.1 مصادر إضافية (21 نوفمبر 2026)

راجعتُ صفحات المنتجات الرسمية. الأسعار موثّقة بتاريخها، وما شكّ فيه كُتب `تحقق من السعر الحالي`. التفاصيل في `docs/COMPETITORS.md` القسم 6. أبرزها:

- [ZATCA — Introduction](https://zatca.gov.sa/en/E-Invoicing/Introduction/Pages/default.aspx) و[Roll-out Phases](https://zatca.gov.sa/en/E-Invoicing/Introduction/Pages/Roll-out-phases.aspx) و[Developer Portal Manual](https://zatca.gov.sa/en/E-Invoicing/SystemsDevelopers/ComplianceEnablementToolbox/Documents/Developer%20Portal%20User%20Manual.pdf).
- [Zoho Books pricing](https://www.zoho.com/sa/books/pricing/): `SAR0 / 60 / 90 / 120 / 280 / 660` شهرياً مفوتر سنوياً + إضافات.
- [Daftra plans](https://www.daftra.com/plans): `120 / 220 / 320 ر.س/شهر`؛ POS offline جهاز إضافي `48.75 ر.س/شهر`.
- [Kashierapp plans](https://kashierapp.com/الباقات): `799 / 1,150 / 2,050 ر.س/سنة`؛ المرحلة 2 من Plus.
- [Odoo 18 Saudi localization](https://www.odoo.com/documentation/18.0/applications/finance/fiscal_localizations/saudi_arabia.html) و[Licenses](https://www.odoo.com/documentation/18.0/legal/licenses.html): `l10n_sa_*`، Community `LGPLv3`، توصية بمحاكاة Fatoora قبل الإنتاج.
- [ERPNext pricing](https://frappe.io/erpnext/pricing): مجاني `GPL-3.0` self-host، زاتكا عبر [zatca_erpgulf](https://github.com/ERPGulf/zatca_erpgulf) خارجي.
- [Akaunting on-premise](https://akaunting.com/plans-on-premise) و[Invoice Ninja](https://www.invoiceninja.com/) (`ELv2`).

### 4.2 ميزة مِعْيار التنافسية

1. محلي 100% وMIT، بلا حد فواتير ولا أقفال POS/فروع/مرحلة 2، وتفعيل الشركات عبر بوابة دفع محلية قابلة للتوسيع.
2. عربي RTL كامل مع طباعة A4 و80mm في نظام واحد.
3. POS + محاسبة + قيود آلية + طابور offline + `idempotencyKey` + فحص جاهزية + عرض سلامة PIH.
4. سيادة البيانات: يعمل على جهاز المستخدم بلا اشتراك سحابي ولا نشر عام، والتفعيل محلي عبر بوابة دفع قابلة للتوسيع.
5. أداة هندسية مدمجة — **ضمن العينة المدروسة** لا يقدّمها أي منافس.

### 4.3 أين نتأخر

1. XAdES B-B / ECDSA-SHA256 / C14N11 وonboarding/sandbox وCSID إنتاجي.
2. توليد QR لحظة البيع بدون اتصال (حالياً عند المزامنة).
3. صلاحيات لكل فرع، سجل تدقيق append-only، إشعارات انتهاء CSID.
4. تطبيقات كاشير ناضجة واتساع وظيفي (CRM/HR/تعدد شركات) أقل من Odoo/دفترة/ERPNext.

**تحذير ترخيصي:** لا نقل كود Odoo Enterprise/tApps أو Invoice Ninja (`ELv2`) أو تطبيقات Akaunting المدفوعة إلى MIT؛ تراخيص `GPL/LGPL` تحتاج مراجعة قبل الدمج. الأسلم تنفيذ نظيف من المواصفات الرسمية.

---

## 5. قاعدة حاكمة

لا يُوصَف مِعْيار بأنه «متوافق مع ZATCA للإنتاج» قبل إتمام **XAdES B-B / ECDSA-SHA256 / C14N11**، وonboarding/CSID، واختبار Reporting/Clearance في Sandbox على 6 مستندات. **نجاح أداة SDK لا يعني اعتماد ZATCA** كما تنص صفحة الهيئة نفسها. الوصف الصادق اليوم: **مفتوح المصدر، عربي، self-hosted، بتكلفة تشغيل صفرية افتراضياً وبوابة دفع محلية لتفعيل الشركات، بتصميم موجّه لـ ZATCA وفي مرحلة الجاهزية للاختبار — غير معتمد رسمياً**.
