import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";

/** رسائل خطأ ثابتة فقط — لا يُعاد أي نص خام من الاستثناءات إلى المتصفح */
export function apiError(error: unknown): NextResponse {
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
      case "NO_USABLE_ZATCA_CERTIFICATE":
      case "ZATCA_CERTIFICATE_EXPIRED":
        return NextResponse.json({ error: "لا توجد شهادة ZATCA صالحة لهذا الفرع" }, { status: 409 });
      case "B2B_INVOICE_REQUIRES_CUSTOMER_VAT":
        return NextResponse.json({ error: "الفاتورة الضريبية تحتاج عميلاً برقم ضريبي" }, { status: 422 });
      case "INVOICE_HAS_NO_LINES":
        return NextResponse.json({ error: "الفاتورة تحتاج صنفًا واحدًا على الأقل" }, { status: 422 });
      case "AUDIT_LOG_FAILED":
        return NextResponse.json({ error: "تعذّر تسجيل الحدث الأمني" }, { status: 500 });
      case "المستخدم غير مرتبط بفرع":
        return NextResponse.json({ error: "المستخدم غير مرتبط بفرع" }, { status: 422 });
      case "لا توجد فترة مالية تغطي هذا النطاق":
        return NextResponse.json({ error: "لا توجد فترة مالية تغطي هذا النطاق" }, { status: 422 });
      default:
        console.error("api_error", error);
        return NextResponse.json({ error: "خطأ داخلي", code: "INTERNAL_ERROR" }, { status: 500 });
    }
  }

  console.error("api_error", error);
  return NextResponse.json({ error: "خطأ داخلي", code: "INTERNAL_ERROR" }, { status: 500 });
}
