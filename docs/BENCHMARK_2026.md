# معيار المقارنة المرجعية 2026 — ستة أنظمة + خارطة تحسين مِعْيار

> تاريخ البحث: **26–27 نوفمبر 2026**. كل رقم مرتبط بمصدر بتاريخه في القسم 7.
> **قواعد حاكمة:** مشروع MIT، محلي بالكامل، بلا نشر ولا remote، بوابة دفع `mock` افتراضياً.
> **يُمنع** نقل كود أو واجهة أو أصول من أي نظام أدناه — Odoo Community `LGPLv3`، Enterprise/QuickBooks/NetSuite/Zoho/قيود/دفترة مملوكة. الذي يُنقل هو **نمط معماري موثّق** فقط، ويُنفَّذ من الصفر.
> **الوصف المعتمد لمِعْيار:** «جاهزية للاختبار — غير معتمد رسمياً»؛ لا يتغير إلا بعد onboarding وSandbox وXAdES B-B ببيانات رسمية.

## 1. ملخص تنفيذي

1. **لا يوجد «أفضل» مطلق.** درجات G2/Capterra/TrustRadius تقيس الرضا والشعبية وحداثة المراجعات، **لا الأمان ولا الضوابط التقنية ولا ZATCA** (G2 scoring 2026-10-26؛ Capterra Shortlist 2026-01-02؛ TrustRadius scoring). لذلك «أعلى تقييم» و«أعلى ضوابط» مساران منفصلان.
2. **مِعْيار يتفوق فعلياً ضمن هذه العينة** في: عربي RTL كامل، self-host بملكية البيانات، تكلفة تشغيل صفرية افتراضياً بلا أقفال باقة، POS + محاسبة + قيود آلية + طابور B2C + idempotency + فحص جاهزية + عرض سلامة السلسلة، وأداة تصميم مضخات مدمجة.
3. **مِعْيار يتأخر** في: XAdES B-B/onboarding/CSID، توليد QR وPIH لحظة البيع دون اتصال، المشتريات/الذمم الدائنة، الفواتير المتكررة، الموازنات، تعدد العملات، التسوية البنكية، التحليلات المتقدمة، والإشعارات. أُنجز تصدير سجل التدقيق ونسخ/استعادة محليان بتمرين فعلي.
4. **أقرب المنافسين للهدف السعودي:** Odoo 20 وقيود (توطين رسمي + POS + HR) ثم Zoho Books ودفترة. **QuickBooks وNetSuite أقوى عالمياً في BI والأتمتة** لكن بلا واجهة عربية أصلية، وZATCA في QBO عبر موصل طرف ثالث.
5. **القرار العملي:** لا يُطارد التفوق الشامل؛ تُسد الفجوات ذات الأثر المباشر على المستخدم والامتثال أولاً (تدقيق/نسخ احتياطي/أداء/تحليلات/مشتريات)، ويُبقى ما يحتاج بيانات ZATCA رسمية `🔒` بلا ادعاء.

## 2. مصفوفة الأنظمة الستة

| النظام | المحاسبة والمشتريات | POS | HR/الرواتب | ZATCA | عربي RTL | الاستضافة والترخيص | ما يُستفاد لمِعْيار |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Odoo 20** (صدر سبتمبر 2026) | قيود تلقائية للفواتير والمصروفات والمخزون، متعدد عملات/شركات، موازنات وتدفقات، AI insights | POS: حفظ الطلبات في متصفح الجهاز، إغلاق درج بقيود، طابعات ePOS/ESC-POS، وسائل دفع متعددة، مستوى `Supervised` في 20 | رواتب تحسب من العقود/الحضور، توطين سعودي يغطي GOSI/WPS/نهاية الخدمة | وحدات `l10n_sa` و`l10n_sa_edi*_pos`؛ B2B clearance وB2C QR؛ Sandbox/Simulation/Production؛ OTP 60 دقيقة | نعم؛ `ar_001` و`ar_SY` RTL في بيانات اللغة | self-host متاح؛ Community `LGPLv3` / Enterprise مرخّص | فصل التوطين عن النواة، بيئة محاكاة قبل الإنتاج، ربط POS بالمحاسبة لا كإضافة |
| **QuickBooks Online Advanced** | Books Upkeep و8 وكلاء AI حسب البائع (لا يمكن إيقافها فرادياً)؛ حجز مخزون وأوامر شراء تلقائية؛ سقف 25 مستخدماً | POS سطح المكتب أُوقف 2023-10-03؛ البديل Shopify POS / Tap to Pay | Payroll AI اختياري مدفوع | **لا أصلاً**؛ عبر تطبيق طرف ثالث (QuiXcel) | **لا**؛ العربية ليست واجهة منتج | SaaS فقط؛ تقارير SOC/ISO عبر بوابة Intuit مقيدة | أتمتة «الاستثناءات فقط» بدل إغراق المستخدم؛ لكن لا يُقلّد سقف الباقة ولا غياب العربية |
| **NetSuite 2026.1/2026.2** | Intelligent Close Manager، إشارات AI، مطابقة بنكية بمساعد AI مع مراجعة بشرية، OneWorld 190 عملة/27 لغة | NetSuite POS وRetail ERP مرتبط بـ GL لحظياً | SuitePeople؛ الرواتب المذكورة رسمياً لـ**الولايات المتحدة** | SuiteApp سعودي رسمي يرسل مستندات ZATCA | **لا**؛ العربية ليست ضمن 27 لغة واجهة | SaaS؛ SOC 1/2 Type 2 + ISO 27001/27018 | إبقاء المراجعة البشرية قبل الإرسال، وتتبع مصدر القيود، وقياس أداء الاستعلامات |
| **Zoho Books** | 50+ تقريراً من Standard؛ تحليلات Ultimate؛ تعدد عملات؛ POS وPayroll تطبيقات منفصلة | Zoho POS منفصل، فواتير دون اتصال | Zoho Payroll منفصل، يقيد في Books؛ نسخة سعودية عربية | **يدّعي** اعتماد Phase 1/2، UBL 2.1 + QR + CSID + رابط دفع، وبيانات داخل السعودية | ثنائي اللغة نعم | SaaS؛ `SAR0/60/90/120/280/660` شهرياً مفوتر سنوياً + إضافات | منع تعديل الفاتورة بعد الإرسال؛ فحص الحقول الإلزامية قبل الإصدار |
| **قيود Qoyod** | فواتير/قيود تلقائية؛ أوامر شراء وتحويل جزئي لفاتورة مشتريات (26 نوفمبر 2026)؛ أصول/موازنات في المتقدمة؛ رسوم على مستوى المستند | POS متكامل: offline، باركود، دفع جزئي/مختلط، PIN، جلسات كاشير، جرد نقد وضبط درج؛ لوحة POS حتى 12 شهراً | QHR منفصل: عقود، حضور، إجازات، مسير، WPS، نهاية خدمة | معتمد حسب البائع؛ المرحلة 2 من باقة Pro فأعلى | نعم RTL | SaaS سحابي داخل المملكة حسب FAQ؛ أساسي 1,200 ر.س/سنة، POS وQHR إضافات | جلسات الكاشير والدفع المختلط ولوحة POS؛ لكن مِعْيار لا يضعها خلف إضافة مدفوعة |
| **دفترة Daftra** | محاسبة، مراكز تكلفة، تقارير مجمعة للفروع، مشتريات/مخزون/CRM | POS سحابي + تطبيق سطح مكتب يعمل دون اتصال حسب الباقة | HRM: عقود، حضور، إجازات، رواتب مدمجة | تكامل Fatoora، توقيع رقمي، تسلسل وإرسال تلقائي حسب البائع | نعم عربي/إنجليسي | SaaS؛ `120/220/320 ر.س/شهر`؛ offline POS جهاز إضافي | تقرير أرباح/خسائر مجمّع للفروع؛ لكن لا ميزة ملكية بيانات محلية |
| **JR** (بحث إضافي غير مطلوب) | عرض→أمر→فاتورة→سند قبض، وأمر شراء→فاتورة مشتريات→سند صرف | لا وحدة POS معلنة | موظفون، عقود، حضور، إجازات، رواتب بقيود آلية | يدّعي Phase 1/2 وCSR/CSID | نعم | SaaS، أسعار «اتصل بنا»، بلا تحديثات منشورة ولا تقييمات G2/Capterra/TrustRadius | يؤكد أن مسار المشتريات + HR المتكامل هو الخطوة التالية الطبيعية بعد وحدة HR |

## 3. درجات التقييم المنشورة (كما رُصدت في 26–27 نوفمبر 2026)

| النظام | G2 | Capterra | TrustRadius | تحذير |
| --- | --- | --- | --- | --- |
| NetSuite | 4.1/5 (5,273) | 4.2/5 (2,085) | 8.2/10 (1,433) | منحنى تعلم/أداء (383/335 ذكراً في G2 pros/cons) |
| QuickBooks Online Advanced | 4.4/5 (589) | 4.4/5 (1,054) | 8.3/10 (576) | شكاوى تقارير/تخصيص/أداء؛ لا عربية ولا ZATCA أصيل |
| Odoo | 4.2/5 (374، تحديث 2026-11-01) | 4.2/5 (1,336، تحديث 2026-11-24) | 8/10 (128) | منحنى تعلم، أخطاء بعد الترقية، ضغط ترقية One App |
| Zoho Books | 4.4–4.5/5 (322–329، **متعارضة**) | 4.4/5 (681، عبر مصدر ناقل) | 8.6/10 (201) | ضعف التسوية البنكية وإعادة الطلب حسب TrustRadius؛ صفحات G2/Capterra مباشرة محجوبة |
| Qoyod | 0/5 (0 تقييم) | 0.0 (0 تقييم) | لا نتائج | رقم `4.8/5 +1400` الذي تعرضه الشركة هو **Google** لا G2/Capterra |
| Daftra | لا درجة موثقة | لا درجة موثقة | 0 مراجعة | `6.7/10` من MakerStack؛ `4.1/5` من موقع منافس — غير مستقل |
| JR | لا نتائج | لا منتج مطابق | لا نتائج | لا تقييم قابل للتحقق |

> لا تُترجم هذه الأرقام إلى «مِعْيار أفضل». مِعْيار بلا مراجعات موثقة بعد؛ أعلى درجة مثل 9.3 لـ FreshBooks أو 98/100 لـ NetSuite في G2 ERP تشمل **حضور سوق** لا علاقة له بجودة الكود.

## 4. بطاقة ضوابط قابلة للقياس (لا ادعاء شهادة)

| المعيار | المرجع | المستهدف القابل للقياس | حالته في مِعْيار اليوم |
| --- | --- | --- | --- |
| تغطية OWASP ASVS 5.0 L1 | ASVS 5.0.0 (2025-05-30)، 70 متطلباً | 70/70 في الأنابيب، صفر Findings حرجة | جزئي：CSRF/IP/rate/تشفير/تدقيق مطبّق؛ لا مصفوفة ASVS آلية بعد |
| أقل الامتيازات | NIST AC-6 + ECC 2:2024 | 100% الأدوار بصلاحيات صريحة، صفر admin افتراضي | ✅ 25 دوراً، 24 مفتاحاً، تقاطع `(شركة، دور)` مع `(فرع/جهاز، دور)`، لا حسابات تجريبية |
| سجل التدقيق | ASVS V16 + NIST AU-2/AU-3 + ZATCA v3 | 100% عمليات القيود/المستخدمين/الصلاحيات بـ«مَن/متى/ماذا/المصدر» | ✅ `AuditLog` مرتبط بعمليات القيود/المستخدمين/الصلاحيات وتصدير CSV بصلاحية المتحكم عبر `/api/audit/export` |
| النسخ والاستعادة | ECC «Backup & Recovery» + NIST CP-9/10 | اختبار استعادة شهري، RPO ≤ 15 دقيقة، RTO ≤ 4 ساعات (أهداف داخلية) | ✅ سكربتات `pg_dump/pg_restore` + سياسة احتفاظ 2190 يوماً + تمرين استعادة فعلي 2575ms في قاعدة معزولة؛ الالتزام الشهري/RPO ما زال تشغيلياً |
| الاحتفاظ واللغة والموقع | ZATCA VAT Records Guideline v3 (مايو 2026) | 6 سنوات افتراضياً، عقارات 15 سنة، سجلات بالعربية، خادم داخل المملكة للخاضع المقيم | جزئي：واجهة وسجلات عربية؛ السياسة/النسخ غير مؤتمتة؛ الموقع يتقرر عند النشر المحلي |
| حماية البيانات الشخصية | SDAIA PDPL | سجل معالجة محدَّث، استرداد/حذف، صفر نقل غير معتمد | ❌ لا سجل معالجة ولا واجهة طلبات حذف |
| الشهادات | ISO 27001:2022 / AICPA SOC 2 | لا يُذكر إلا بعد تدقيق مستقل | ❌ لا شهادة — **يُمنع الادعاء** |
| سلامة الفاتورة | ZATCA Detailed Guideline | رفض الحقول الناقصة قبل الإصدار، صفر رفض بسبب بيانات | ✅ `preflight` + فحص سلامة السلسلة؛ 🔒 التوقيع/onboarding |

## 5. فجوات مِعْيار بالأولوية (من جرد الكود 26 نوفمبر 2026)

| الأولوية | الفجوة | الدليل في الكود |
| --- | --- | --- |
| P0 | `AuditLog` موجود في المخطط لكن غير مستخدم، ولا تصدير للتدقيق | `prisma/schema.prisma` نموذج `AuditLog`؛ `src/app/api/security/route.ts` يعرض آخر 80 حدثاً فقط |
| ✅ | نسخ/استعادة محلية بسياسة احتفاظ وتمرين فعلي | `scripts/backup.ts` + `docs/DEPLOY.md` + نتيجة 29 نوفمبر 2026 |
| P0 | استعلامات غير محدودة وN+1 في استيراد المنتجات | `api/products/route.ts:23`، `api/inventory/route.ts:21`، `api/users/route.ts:35`، `api/products/import/commit/route.ts:56-131` |
| P0 | مركز الامتثال يجلب 1,000 فاتورة مع `signedXml` | `api/compliance/route.ts:22-27` |
| P1 | لا أوامر شراء/موردين/ذمم دائنة، ولا فواتير متكررة، ولا موازنات | لا نماذج `PurchaseOrder`/`Supplier`/`Budget` في المخطط |
| P1 | لا تسوية بنكية، ولا عملات متعددة، ولا تحليلات أعمار الديون/التدفق النقدي | `cash-statement.ts` يغطي النقد/البنك فقط؛ `reports/page.tsx` تقريران بسيطان |
| P1 | لا إشعارات بريد/SMS ولا لوحات حسب الدور | تنبيه CSID داخل الواجهة فقط؛ `/dashboard` لوحة واحدة |
| P1 | وسم `sync` في PWA بلا مستمع في العامل الخدمي | `PwaProvider.tsx:38-42` مقابل `public/sw.js` |
| 🔒 | XAdES B-B/ECDSA/C14N11، PIH والوسوم 6–9، onboarding/CSID، QR لحظة البيع | `docs/ROADMAP.md` P0 5–9 و44 |

## 6. خارطة التحسين المقترحة (تُنفَّذ باختبار + تحقق + commit محلي)

### الموجة 1 — كفاءة وثقة (لا تعتمد على بيانات خارجية)
1. **تصدير سجل التدقيق**: استخدام `AuditLog` فعلياً مع مرشح `(tenantId, التاريخ، النوع)` وتصدير CSV بصلاحية المتحكم، وربط أحداث القيود/المستخدمين/الصلاحيات به. الأثر: ASVS V16 + ZATCA v3 + ثقة التقييم.
2. **نسخ/استعادة محلية**: ✅ سكربتات `pg_dump`/`pg_restore` بسياسة احتفاظ قابلة للضبط (افتراضي 6 سنوات)، ودليل «تمرين استعادة» شهري وقياس RPO/RTO داخلي؛ نُفّذ تمرين أولي فعلي 2575ms في `miyar_restore_test`.
3. **تحسين الأداء**: حدود وصفحات لقوائم المنتجات/المخزون/المستخدمين، استبدال حلقات `findFirst` في الاستيراد بخرائط مُجمّعة مسبقاً، وإزالة `signedXml` من قائمة الامتثال مع إبقائه في عرض الفاتورة المفصلة. الأثر: يعالج شكوى «بطء مع البيانات الكبيرة» الشائعة في مراجعات QBO/NetSuite.
4. **تحليلات إدارية**: أعمار الذمم المدينة، تدفق نقدي متوقع، مقارنة فترية، أفضل العملاء — باستعلامات محدودة وفهارس `(tenantId, date)`. الأثر: أقرب إلى Zoho/Odoo دون تعقيد ERP.
5. **قياس رضا داخلي**: سؤالان («سهولة الاستخدام» / «يلبي المتطلبات») داخل الواجهة + تتبع نسبة «أوصي»، تمهيداً لمراجعات موثقة لاحقاً. الأثر: G2 يرجّح هذين البندين بقوة.

### الموجة 2 — اكتمال وظيفي
6. ✅ أوامر شراء وموردون وذمم دائنة مع قيود آلية عند الاستلام (نمط JR/Odoo، تنفيذ نظيف) — الدفعة 1–2 من العنصر 78.
7. ✅ فواتير متكررة بموافقة ولكل شركة، بلا إرسال تلقائي قبل المراجعة — الدفعة 3.
8. ✅ استيراد كشف بنك ومطابقة يدوية مع بقاء السندات متوازنة — الدفعة 4.
9. ✅ تعدد عملات بمعدلات مُثبَّتة تُدخلها الإدارة، مع إبقاء QR/UBL والقيد بالريال — الدفعة 5؛ الجانب المُشتري مؤجّل.
10. لوحات حسب الدور وإشعارات داخلية قابلة للتعطيل (بلا SMTP خارجي افتراضياً).

### الموجة 3 — محجوزة على بيانات رسمية `🔒`
11. XAdES B-B / ECDSA-SHA256 / C14N 1.1، PIH والوسوم 6–9، onboarding وCSID واختبار 6 مستندات في Sandbox.
12. حجز ICV وتوليد QR/PIH محلياً وقت البيع B2C مع إبلاغ خلال 24 ساعة.
13. Background Sync على LAN يحتاج HTTPS؛ يُبقى الطابور الحالي عند إعادة فتح `/pos`.

## 7. المصادر

### Odoo 20
- [Odoo 20 release notes](https://www.odoo.com/odoo-20-release-notes) و[وثائق 20.0](https://www.odoo.com/documentation/20.0/) — سبتمبر 2026، وصول 26 نوفمبر 2026.
- [POS use/hardware/payments](https://www.odoo.com/documentation/20.0/applications/sales/point_of_sale/use.html) · [Saudi localization](https://www.odoo.com/documentation/20.0/applications/finance/fiscal_localizations/saudi_arabia.html) · [Payroll Saudi](https://www.odoo.com/documentation/20.0/applications/hr/payroll/payroll_localizations/saudi_arabia.html) · [AI](https://www.odoo.com/documentation/20.0/applications/productivity/ai.html) · [Licenses](https://www.odoo.com/page/editions) · G2/Capterra/TrustRadius (وصول 26 نوفمبر 2026).

### QuickBooks / NetSuite
- [QBO Advanced Fall 2026](https://quickbooks.intuit.com/r/product-update/whats-new-quickbooks-advanced-fall-2026/) · [Intuit AI overview](https://quickbooks.intuit.com/learn-support/en-us/help-article/accounting-bookkeeping/overview-agents-quickbooks-online/L9irCAtK4_US_en_US) · [Arabic unavailable](https://quickbooks.intuit.com/learn-support/global/manage-your-account/hi-there-mubarak-khaldi-at-this-time-the-arabic-langua/01/384227) · [Desktop POS discontinued](https://quickbooks.intuit.com/learn-support/en-us/help-article/discontinued-offering/quickbooks-desktop-point-sale-discontinuation/L407dYuCG_US_en_US) · [QuiXcel connector](https://quickbooks.intuit.com/app/apps/appdetails/zatcaconnector/) · [API limits](https://static.developer.intuit.com/output_html/qbo/docs/learn/limits-and-throttles.html).
- [NetSuite 2026.1 AI close](https://www.netsuite.com/portal/resource/articles/financial-management/netsuite-2026-1-features-new-ai-close-and-cash-management-ai-agents-for-enterprise-performance-management-and-more.shtml) · [2026.2 bank rec](https://www.netsuite.com/portal/resource/articles/financial-management/netsuite-2026-2-adds-ai-capabilities-for-smarter-bank-reconciliation-close-management-labor-insights-and-more.shtml) · [OneWorld](https://www.netsuite.com/portal/products/global-business-management.shtml) · [UI languages](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N479109.html) · [Saudi e-invoicing SuiteApp](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/article_5133809154.html) · [GRC](https://www.netsuite.com/portal/products/erp/financial-management/governance-risk-compliance.shtml).

### Zoho / قيود / دفترة / JR
- [Zoho pricing SA](https://www.zoho.com/sa/books/pricing/) · [Zoho e-invoicing](https://www.zoho.com/sa/books/e-invoicing/) · [Zoho AI](https://www.zoho.com/sa/books/accounting-software/ai-in-accounting/) · [TrustRadius Zoho](https://www.trustradius.com/products/zoho-books).
- [قيود الرئيسية](https://www.qoyod.com/) · [باقات](https://www.qoyod.com/knowledge-base/%d8%a8%d8%a7%d9%82%d8%a7%d8%aa-%d9%82%d9%8a%d9%88%d8%af-%d9%84%d9%84%d8%a7%d8%b4%d8%aa%d8%b1%d8%a7%d9%83-qoyod-2025/) · [POS](https://www.qoyod.com/point-of-sale/) · [QHR](https://www.qoyod.com/qhr/) · [تحديث 26 نوفمبر 2026](https://www.qoyod.com/releases/partial-purchase-order-to-invoice/) · [G2](https://www.g2.com/products/qoyod-cloud-accounting-software/reviews) · [Capterra](https://www.capterra.com/p/10033103/Qoyod/).
- [دفترة الخطط](https://www.daftra.com/plans) · [الفوترة السعودية](https://www.daftra.com/الفاتورة-الإلكترونية-السعودية/) · [الفروع](https://www.daftra.com/en/branches/) · [TrustRadius](https://www.trustradius.com/products/daftra).
- [JR](https://jrltd.com.sa/ar/) · [دليل ZATCA](https://jrltd.com.sa/en/tools/help/zatca/) · [التقارير](https://jrltd.com.sa/en/tools/help/reporting/).

### معايير التقييم والضوابط
- [G2 scoring](https://documentation.g2.com/docs/research-scoring-methodologies.md) (2026-10-26) · [Capterra Shortlist](https://insights.capterra.com/shortlist/) (2026-01-02) · [TrustRadius scoring](https://www.trustradius.com/static/about-trustradius-scoring) · [Best Accounting 2026](https://www.trustradius.com/categories/accounting).
- [OWASP ASVS 5.0.0](https://owasp.org/www-project-application-security-verification-standard/) (2025-05-30) · [NIST SP 800-53 Rev.5](https://csrc.nist.gov/pubs/sp/800/53/r5/upd1/final) · [NCA ECC 2:2024](https://nca.gov.sa/en/regulatory-documents/controls-list/ecc/) · [SDAIA PDPL](https://sdaia.gov.sa/en/SDAIA/about/Pages/RegulationsAndPolicies.aspx).
- [ZATCA VAT Records Guideline v3](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-for-Tax-Invoicing-and-Records-under-VAT-Provisions.pdf) (مايو 2026) · [Detailed E-Invoicing Guideline](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-Invoicing_Detailed__Guideline.pdf) · [ISO 27001:2022 Annex A](https://atalayagrc.com/en/iso-27001-2022-annex-a-changes/) · [AICPA SOC 2](https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2).

> **قاعدة حكم نهائية:** أي تحديث يُترجم إلى كود يجب أن يمر باختبار انحدار + تحقق عملي + commit محلي، وأي مقترح يحتاج خدمة مدفوعة أو استضافة عامة يُرفض. الأدوار/الأسعار أعلاه قد تتغير؛ ما لم يُوثَّق بدليل رسمي يُوسَم «غير مؤكد» ولا يُحوَّل إلى قرار برمجي.
