/**
 * طبقة دفع محايدة: لا مفاتيح ولا رسوم ولا اتصال خارجي افتراضياً.
 * المحاكي المحلي يكفي لاختبار دورة الاشتراك بالكامل، وواجهة Gateway
 * جاهزة لإضافة مزوّد حقيقي لاحقاً دون لمس منطق التفعيل.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

export type CheckoutInput = {
  reference: string;
  amountCents: number;
  currency: string;
  tenantName: string;
};

export type CheckoutResult = {
  mode: "local" | "redirect";
  checkoutUrl: string;
  instructions: string;
};

export type PaymentCallback = {
  reference: string;
  status: "PAID" | "FAILED";
};

export interface PaymentGateway {
  readonly id: string;
  readonly label: string;
  readonly external: boolean;
  createCheckout(input: CheckoutInput): Promise<CheckoutResult>;
  /** التحقق من توقيع Webhook — لا يُثق بأي طلب دون توقيع صالح */
  verify(rawBody: string, signature: string | null): boolean;
  /** يستخدمه المحاكي المحلي لتوقيع تأكيد الدفع */
  sign(payload: string): string;
}

function webhookSecret(): string {
  // سر Webhook مستقل عن سر الجلسة: لا يُ reused توقيع الدفع في مصادقة المستخدمين.
  const secret = process.env.PAYMENT_WEBHOOK_SECRET;
  if (!secret) throw new Error("PAYMENT_SECRET_MISSING");
  return secret;
}

function hmac(payload: string): string {
  return createHmac("sha256", webhookSecret()).update(payload).digest("hex");
}

function verifyHmac(rawBody: string, signature: string | null): boolean {
  if (!signature || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = Buffer.from(hmac(rawBody), "hex");
  const received = Buffer.from(signature, "hex");
  return expected.length === received.length && timingSafeEqual(expected, received);
}

/** بوابة محلية: لا تحويل مالي، تُستخدم لاختبار التفعيل وإنشاء الحسابات */
const mockGateway: PaymentGateway = {
  id: "mock",
  label: "محاكٍ محلي (بلا رسوم أو مزوّد خارجي)",
  external: false,
  async createCheckout({ reference }) {
    return {
      mode: "local",
      checkoutUrl: `/pay/${encodeURIComponent(reference)}`,
      instructions: "صفحة دفع تجريبية محلية — لا تُحوَّل أي أموال ولا يُتصل بأي جهة.",
    };
  },
  verify: verifyHmac,
  sign: hmac,
};

/**
 * مزوّد غير مكوّن: نفشل بوضوح بدل الادعاء بالربط.
 * إضافة مزوّد حقيقي = تنفيذ PaymentGateway جديد هنا مع مفاتيحه في .env.
 */
const unconfiguredGateway = (id: string): PaymentGateway => ({
  id,
  label: `مزوّد غير مكوّن (${id})`,
  external: true,
  async createCheckout() {
    throw new Error("GATEWAY_NOT_CONFIGURED");
  },
  verify() {
    return false;
  },
  sign() {
    throw new Error("GATEWAY_NOT_CONFIGURED");
  },
});

export function getGateway(): PaymentGateway {
  const id = (process.env.PAYMENT_GATEWAY || "mock").trim().toLowerCase();
  return id === "mock" ? mockGateway : unconfiguredGateway(id);
}
