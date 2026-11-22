import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { applyPaymentCallback } from "@/lib/payments/callback";
import { getGateway } from "@/lib/payments/gateway";
import { prisma } from "@/lib/prisma";
import { requireAuth, requirePlatformAdmin } from "@/lib/rbac";

const schema = z.object({ reference: z.string().min(4).max(80) });

/** تأكيد المحاكي المحلي: يوقّع الحمولة بنفس سر Webhook ثم يمرّ عبر المسار الحقيقي */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(["ADMIN"], { allowInactive: true });
    requirePlatformAdmin(user);
    const parsed = schema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 422 });

    const order = await prisma.paymentOrder.findUnique({
      where: { reference: parsed.data.reference },
      select: { id: true, reference: true, gateway: true, tenantId: true, status: true },
    });
    if (!order) throw new Error("PAYMENT_ORDER_NOT_FOUND");
    if (order.gateway !== "mock") throw new Error("GATEWAY_NOT_CONFIGURED");

    const gateway = getGateway();
    const raw = JSON.stringify({ reference: order.reference, status: "PAID" });
    const result = await applyPaymentCallback(raw, gateway.sign(raw));
    return NextResponse.json({
      ok: true,
      tenantId: result.tenantId ?? order.tenantId,
      credentials: result.credentials ?? [],
      message: "تم تفعيل الشركة وإنشاء حساباتها",
    });
  } catch (error) {
    return apiError(error);
  }
}
