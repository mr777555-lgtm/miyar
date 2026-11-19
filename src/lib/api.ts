import { NextResponse } from "next/server";

export function apiError(error: unknown): NextResponse {
  if (error instanceof Error) {
    switch (error.message) {
      case "UNAUTHORIZED":
        return NextResponse.json({ error: "يجب تسجيل الدخول أولاً" }, { status: 401 });
      case "FORBIDDEN":
        return NextResponse.json({ error: "غير مسموح لك بهذا الإجراء" }, { status: 403 });
      case "IP_BLOCKED":
        return NextResponse.json({ error: "الوصول محظور من هذا العنوان" }, { status: 403 });
      default:
        return NextResponse.json({ error: error.message }, { status: 400 });
    }
  }
  return NextResponse.json({ error: "خطأ غير متوقع" }, { status: 500 });
}
