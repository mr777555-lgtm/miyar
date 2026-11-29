import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { HttpError } from "./errors";

/** رموز أخطاء الفواتير المتكررة والتسوية البنكية تُترجم لرسائل عربية ثابتة. */
const FEATURE_MESSAGES: Record<string, string> = {
  RECURRING_TEMPLATE_NOT_FOUND: "قالب الفاتورة المتكررة غير موجود",
  RECURRING_RUN_NOT_FOUND: "طلب إصدار الفاتورة غير موجود",
  RECURRING_SEPARATION_OF_DUTIES: "لا يمكن لمن أنشأ القالب أو طلب الإصدار أن يعتمده؛ يلزم مستخدم آخر",
  RECURRING_TEMPLATE_NOT_APPROVED: "يجب اعتماد القالب قبل طلب إصدار فاتورة منه",
  RECURRING_TEMPLATE_LOCKED: "لا يمكن تعديل قالب مُلغى أو مكتمل",
  RECURRING_NOT_DUE: "لم يحن موعد الإصدار بعد",
  RECURRING_LIMIT_REACHED: "استنفد القالب عدد الفواتير المسموح له",
  RECURRING_RUN_NOT_PENDING: "طلب الإصدار ليس في حالة انتظار الاعتماد",
  RECURRING_CUSTOMER_INVALID: "العميل غير موجود أو غير مفعّل لهذه الشركة",
  RECURRING_CUSTOMER_VAT_REQUIRED: "الفاتورة الضريبية تحتاج عميلاً برقم ضريبي",
  RECURRING_DATE_PAST: "لا يمكن إنشاء قالب بتاريخ استحقاق ماضٍ",
  RECURRING_DATE_RANGE_INVALID: "تاريخ نهاية القالب قبل أول استحقاق",
  RECURRING_INTERVAL_INVALID: "دورية القالب غير صالحة",
  RECURRING_LIMIT_INVALID: "عدد مرات التكرار غير صالح",
  RECURRING_LINE_INVALID: "أحد أصناف القالب غير صالح",
  BANK_STATEMENT_NOT_FOUND: "كشف البنك غير موجود",
  BANK_STATEMENT_LINE_NOT_FOUND: "سطر كشف البنك غير موجود",
  BANK_STATEMENT_EMPTY: "الكشف لا يحتوي على صفوف بيانات",
  BANK_STATEMENT_TOO_LARGE: "عدد صفوف الكشف يتجاوز الحد المسموح",
  BANK_STATEMENT_PERIOD_INVALID: "نافذة تاريخ الكشف غير صالحة",
  BANK_STATEMENT_DATE_OUT_OF_PERIOD: "أحد التواريخ خارج نافذة الكشف",
  BANK_STATEMENT_BRANCH_REQUIRED: "الفرع مطلوب لاستيراد كشف البنك",
  BANK_STATEMENT_LINE_NUMBER_INVALID: "أرقام سطور الكشف غير متسلسلة",
  BANK_STATEMENT_AMOUNT_INVALID: "أحد مبالغ الكشف غير صالح",
  BANK_STATEMENT_LOCKED: "لا يمكن تعديل كشف مُقرّر أو مُلغى",
  BANK_STATEMENT_NOTES_REQUIRED: "توجد سطور غير مطابقة؛ يلزم سبب مسجّل قبل الإقرار",
  BANK_ACCOUNT_INVALID: "الحساب المحدد ليس حساباً بنكياً نشطاً لهذه الشركة",
  BANK_LINE_NOT_UNMATCHED: "السطر ليس في حالة انتظار المطابقة",
  BANK_LINE_NOT_MATCHED: "السطر غير مطابق حالياً",
  BANK_VOUCHER_INVALID: "السند غير صالح للمطابقة مع هذا الحساب والفرع",
  BANK_VOUCHER_ALREADY_MATCHED: "هذا السند مطابق بالفعل لسطر آخر",
  BANK_MATCH_AMOUNT_MISMATCH: "مبلغ السند لا يساوي مبلغ سطر الكشف",
  BANK_MATCH_DATE_OUT_OF_RANGE: "تاريخ السند خارج نافذة المطابقة المسموح بها",
  CURRENCY_INVALID: "رمز العملة غير صالح",
  EXCHANGE_RATE_NOT_CONFIGURED: "لا يوجد سعر مُثبَّت لهذه العملة في تاريخ المستند",
  EXCHANGE_RATE_INVALID: "السعر المُثبَّت للعملة غير صالح",
  EXCHANGE_RATE_DATE_INVALID: "تاريخ السعر غير صالح",
  FX_AMOUNT_INVALID: "المبلغ أو معامل التحويل غير صالح",
  EXCHANGE_RATE_BASE_IMMUTABLE: "عملة الأساس SAR لا تحتاج سعر تحويل",
  EXCHANGE_RATE_NOT_FOUND: "السعر المُثبَّت غير موجود",
};

/** لا تُكتب نصوص الاستثناءات الخام إلى السجلات: قد تحمل أسراراً أو استعلامات Prisma. */
function errorLog(error: unknown): { type: string; code?: string } {
  if (!(error instanceof Error)) return { type: "unknown" };
  const code = (error as { code?: unknown }).code;
  return {
    type: error.name,
    ...(typeof code === "string" && code.length <= 64 ? { code } : {}),
  };
}

/** رسائل خطأ ثابتة فقط — لا يُعاد أي نص خام من الاستثناءات إلى المتصفح */
export function apiError(error: unknown): NextResponse {
  if (error instanceof HttpError) {
    const message = (error.code && FEATURE_MESSAGES[error.code]) || error.message;
    return NextResponse.json({ error: message, ...(error.code ? { code: error.code } : {}) }, { status: error.status });
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    return NextResponse.json({ error: "الطلب مكرر أو قيمة مكررة" }, { status: 409 });
  }

  if (error instanceof Error) {
    switch (error.message) {
      case "UNAUTHORIZED":
        return NextResponse.json({ error: "يجب تسجيل الدخول أولاً" }, { status: 401 });
      case "FORBIDDEN":
        return NextResponse.json({ error: "غير مسموح لك بهذا الإجراء" }, { status: 403 });
      case "IP_BLOCKED":
        return NextResponse.json({ error: "الوصول محظور من هذا العنوان" }, { status: 403 });
      case "INVALID_REFERENCE":
        return NextResponse.json({ error: "أحد المراجع لا يعود إلى هذه المؤسسة" }, { status: 422 });
      case "INVALID_IDEMPOTENCY_KEY":
        return NextResponse.json(
          { error: "مفتاح منع التكرار يجب أن يكون بين 8 و120 حرفًا", code: "INVALID_IDEMPOTENCY_KEY" },
          { status: 422 },
        );
      case "NO_USABLE_ZATCA_CERTIFICATE":
      case "ZATCA_CERTIFICATE_EXPIRED":
        return NextResponse.json({ error: "لا توجد شهادة ZATCA صالحة لهذا الفرع" }, { status: 409 });
      case "B2B_INVOICE_REQUIRES_CUSTOMER_VAT":
        return NextResponse.json({ error: "الفاتورة الضريبية تحتاج عميلاً برقم ضريبي" }, { status: 422 });
      case "INVOICE_HAS_NO_LINES":
        return NextResponse.json({ error: "الفاتورة تحتاج صنفًا واحدًا على الأقل" }, { status: 422 });
      case "AUDIT_LOG_FAILED":
        return NextResponse.json({ error: "تعذّر تسجيل الحدث الأمني" }, { status: 500 });
      case "ZATCA_ALREADY_SUBMITTED":
        return NextResponse.json(
          { error: "هذه الفاتورة أُرسلت مسبقاً إلى ZATCA لهذه المرحلة", code: "ZATCA_ALREADY_SUBMITTED" },
          { status: 409 },
        );
      case "ZATCA_SUBMISSION_IN_DOUBT":
        return NextResponse.json(
          {
            error: "إرسال سابق لهذه الفاتورة نتيجته غير مؤكدة — راجع سجل الإرسال قبل أي محاولة جديدة",
            code: "ZATCA_SUBMISSION_IN_DOUBT",
          },
          { status: 409 },
        );
      case "ZATCA_GATEWAY_UNAVAILABLE":
        return NextResponse.json(
          { error: "تعذّر الاتصال ببوابة ZATCA", code: "ZATCA_GATEWAY_UNAVAILABLE" },
          { status: 502 },
        );
      case "BRANCH_SCOPE_DENIED":
        return NextResponse.json(
          { error: "هذا الفرع خارج نطاق صلاحيتك", code: "BRANCH_SCOPE_DENIED" },
          { status: 403 },
        );
      case "FEEDBACK_REPEATED":
        return NextResponse.json(
          { error: "تم تسجيل تقييمك خلال آخر 90 يوماً — لا حاجة لإرساله مجدداً", code: "FEEDBACK_REPEATED" },
          { status: 409 },
        );
      case "VAT_DUPLICATE":
        return NextResponse.json({ error: "هذا الرقم الضريبي مسجّل لشركة أخرى" }, { status: 409 });
      case "INVALID_VAT":
        return NextResponse.json({ error: "الرقم الضريبي يجب أن يتكوّن من 15 رقمًا" }, { status: 422 });
      case "INVALID_CR":
        return NextResponse.json({ error: "السجل التجاري يجب أن يتكوّن من أرقام فقط" }, { status: 422 });
      case "INVALID_ADDRESS":
        return NextResponse.json({ error: "العنوان المسجّل قصير جداً (10 أحرف على الأقل)" }, { status: 422 });
      case "TENANT_NOT_FOUND":
        return NextResponse.json({ error: "الشركة غير موجودة" }, { status: 404 });
      case "TENANT_ACCESS_DENIED":
        return NextResponse.json({ error: "غير مسموح لك بالوصول إلى هذه الشركة" }, { status: 403 });
      case "TENANT_SUSPENDED":
        return NextResponse.json({ error: "هذه الشركة موقوفة — راجع المدير" }, { status: 403 });
      case "SUBSCRIPTION_INACTIVE":
        return NextResponse.json(
          { error: "اشتراك هذه الشركة غير مفعّل — راجع مدير المنصة", code: "SUBSCRIPTION_INACTIVE" },
          { status: 402 },
        );
      case "PLATFORM_ADMIN_ONLY":
        return NextResponse.json({ error: "هذا الإجراء مقتصر على المتحكم الوحيد في المنصة" }, { status: 403 });
      case "CAPABILITY_DENIED":
        return NextResponse.json(
          { error: "هذا الإجراء غير مسموح لك حسب مصفوفة الصلاحيات التي حددها المتحكم", code: "CAPABILITY_DENIED" },
          { status: 403 },
        );
      case "PAYMENT_ORDER_NOT_FOUND":
        return NextResponse.json({ error: "طلب الدفع غير موجود" }, { status: 404 });
      case "PAYMENT_ORDER_NOT_PENDING":
        return NextResponse.json({ error: "تمت معالجة طلب الدفع مسبقاً" }, { status: 409 });
      case "PAYMENT_SIGNATURE_INVALID":
        return NextResponse.json({ error: "توقيع الدفع غير صالح" }, { status: 403 });
      case "PAYMENT_SECRET_MISSING":
        return NextResponse.json({ error: "سر الدفع غير مضبوط على الخادم" }, { status: 503 });
      case "GATEWAY_NOT_CONFIGURED":
        return NextResponse.json(
          { error: "مزوّد الدفع غير مكوّن — المحاكي المحلي هو الواجهة المتاحة حالياً" },
          { status: 503 },
        );
      case "USER_NOT_FOUND":
        return NextResponse.json({ error: "المستخدم غير موجود" }, { status: 404 });
      case "EMAIL_DUPLICATE":
        return NextResponse.json({ error: "البريد الإلكتروني مستخدم بالفعل" }, { status: 409 });
      case "CANNOT_CHANGE_PLATFORM_ADMIN":
        return NextResponse.json({ error: "صلاحية المتحكم الوحيد لا تُغيَّر من الواجهة" }, { status: 403 });
      case "NO_ACTIVE_BRANCH":
        return NextResponse.json({ error: "تحتاج الشركة إلى فرع واحد على الأقل قبل توليد CSR" }, { status: 422 });
      case "VOUCHER_INVALID_AMOUNT":
        return NextResponse.json({ error: "مبلغ السند يجب أن يكون أكبر من صفر", code: "VOUCHER_INVALID_AMOUNT" }, { status: 422 });
      case "VOUCHER_SAME_ACCOUNT":
        return NextResponse.json({ error: "لا يمكن أن يكون الحساب المالي والحساب المقابل متطابقين", code: "VOUCHER_SAME_ACCOUNT" }, { status: 422 });
      case "VOUCHER_ACCOUNT_INVALID":
        return NextResponse.json({ error: "أحد الحسابات غير موجود أو غير مفعّل لهذه الشركة", code: "VOUCHER_ACCOUNT_INVALID" }, { status: 422 });
      case "VOUCHER_ACCOUNT_NOT_CASH":
        return NextResponse.json({ error: "الحساب المالي يجب أن يكون حساب نقدية أو بنك نشط يبدأ بالرمز 11", code: "VOUCHER_ACCOUNT_NOT_CASH" }, { status: 422 });
      case "VOUCHER_ACCOUNT_KIND_MISMATCH":
        return NextResponse.json({ error: "الحساب المالي لا يطابق نوع السند المختار (نقدي أو بنكي)", code: "VOUCHER_ACCOUNT_KIND_MISMATCH" }, { status: 422 });
      case "VOUCHER_BRANCH_REQUIRED":
        return NextResponse.json({ error: "يجب ربط المستخدم بفرع قبل إنشاء السند", code: "VOUCHER_BRANCH_REQUIRED" }, { status: 422 });
      case "VOUCHER_BRANCH_INVALID":
        return NextResponse.json({ error: "الفرع غير موجود أو لا يتبع الشركة الحالية", code: "VOUCHER_BRANCH_INVALID" }, { status: 422 });
      case "VOUCHER_INVALID_DATE":
        return NextResponse.json({ error: "تاريخ السند غير صالح", code: "VOUCHER_INVALID_DATE" }, { status: 422 });
      case "VOUCHER_NOT_FOUND":
        return NextResponse.json({ error: "السند غير موجود", code: "VOUCHER_NOT_FOUND" }, { status: 404 });
      case "VOUCHER_ALREADY_CANCELLED":
        return NextResponse.json({ error: "تم إلغاء هذا السند مسبقاً", code: "VOUCHER_ALREADY_CANCELLED" }, { status: 409 });
      case "VOUCHER_JOURNAL_MISSING":
        return NextResponse.json({ error: "القيد المحاسبي للسند غير موجود", code: "VOUCHER_JOURNAL_MISSING" }, { status: 409 });
      case "CASH_STATEMENT_INVALID_DATE":
        return NextResponse.json({ error: "نطاق تاريخ الكشف غير صالح", code: "CASH_STATEMENT_INVALID_DATE" }, { status: 422 });
      case "SUPPLIER_INVOICE_NOT_FOUND":
        return NextResponse.json({ error: "فاتورة المورد غير موجودة", code: "SUPPLIER_INVOICE_NOT_FOUND" }, { status: 404 });
      case "SUPPLIER_INVOICE_ALREADY_CANCELLED":
        return NextResponse.json({ error: "تم إلغاء هذه الفاتورة مسبقاً", code: "SUPPLIER_INVOICE_ALREADY_CANCELLED" }, { status: 409 });
      case "SUPPLIER_INVOICE_JOURNAL_MISSING":
      case "CHART_OF_ACCOUNTS_INCOMPLETE":
        return NextResponse.json({ error: "القيود المحاسبية لهذه الفاتورة غير مكتملة", code: "SUPPLIER_INVOICE_CONFIG" }, { status: 409 });
      case "SUPPLIER_INVOICE_JOURNAL_UNBALANCED":
        return NextResponse.json({ error: "قيد الفاتورة غير متوازن — لم تُنشأ الفاتورة", code: "SUPPLIER_INVOICE_JOURNAL_UNBALANCED" }, { status: 422 });
      case "VOUCHER_SUPPLIER_PAYMENT_INVALID":
      case "VOUCHER_COUNTER_NOT_SUPPLIER":
      case "VOUCHER_SUPPLIER_INVOICE_INVALID":
        return NextResponse.json({ error: "سند الدفع يجب أن يربط حساب مورد بفاتورة مورد مرحّلة", code: "VOUCHER_SUPPLIER_INVALID" }, { status: 422 });
      case "VOUCHER_PAYMENT_EXCEEDS_BALANCE":
        return NextResponse.json({ error: "المبلغ يتجاوز رصيد الفاتورة المستحق", code: "VOUCHER_PAYMENT_EXCEEDS_BALANCE" }, { status: 409 });
      case "POS_BRANCH_REQUIRED":
        return NextResponse.json({ error: "المستخدم غير مرتبط بفرع — لا يمكن فتح جلسة كاشير", code: "POS_BRANCH_REQUIRED" }, { status: 422 });
      case "POS_SESSION_SECRET_MISSING":
        return NextResponse.json({ error: "سر بصمة جلسات الكاشير غير مضبوط على الخادم", code: "POS_SESSION_SECRET_MISSING" }, { status: 503 });
      case "POS_SESSION_PASSWORD_INVALID":
        return NextResponse.json({ error: "كلمة المرور غير صحيحة — لم تُختَم الجلسة", code: "POS_SESSION_PASSWORD_INVALID" }, { status: 403 });
      case "POS_SESSION_ALREADY_CLOSED":
        return NextResponse.json({ error: "هذه الجلسة مُختَمة بالفعل", code: "POS_SESSION_ALREADY_CLOSED" }, { status: 409 });
      case "POS_SESSION_NOT_FOUND":
        return NextResponse.json({ error: "جلسة الكاشير غير موجودة", code: "POS_SESSION_NOT_FOUND" }, { status: 404 });
      case "POS_SESSION_FORBIDDEN":
        return NextResponse.json({ error: "هذه الجلسة تعود لمستخدم أو فرع آخر", code: "POS_SESSION_FORBIDDEN" }, { status: 403 });
      case "المستخدم غير مرتبط بفرع":
        return NextResponse.json({ error: "المستخدم غير مرتبط بفرع" }, { status: 422 });
      case "لا توجد فترة مالية تغطي هذا النطاق":
        return NextResponse.json({ error: "لا توجد فترة مالية تغطي هذا النطاق" }, { status: 422 });
      default:
        console.error("api_error", errorLog(error));
        return NextResponse.json({ error: "خطأ داخلي", code: "INTERNAL_ERROR" }, { status: 500 });
    }
  }

  console.error("api_error", errorLog(error));
  return NextResponse.json({ error: "خطأ داخلي", code: "INTERNAL_ERROR" }, { status: 500 });
}
