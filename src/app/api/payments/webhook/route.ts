import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { applyPaymentCallback } from "@/lib/payments/callback";

/**
 * نقطة استقبال Webhook عامة محمية بتوقيع HMAC فقط (لا جلسة).
 * جدار الحماية يستثنيها من فحص Origin لأن مزوّد الدفع لا يرسل origin محلياً.
 */
export async function POST(request: Request) {
  try {
    const raw = await request.text();
    const signature = request.headers.get("x-payment-signature");
    const result = await applyPaymentCallback(raw, signature);
    return NextResponse.json({ ok: true, ignored: result.ignored ?? false });
  } catch (error) {
    return apiError(error);
  }
}
