import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { getGateway } from "@/lib/payments/gateway";
import { prisma } from "@/lib/prisma";
import { requireAuth, requirePlatformAdmin } from "@/lib/rbac";

/** بيانات طلب الدفع لصفحة المحاكاة — للمتحكم وحده */
export async function GET(request: Request) {
  try {
    const user = await requireAuth(undefined, { allowInactive: true });
    requirePlatformAdmin(user);
    const reference = new URL(request.url).searchParams.get("reference") ?? "";
    const order = await prisma.paymentOrder.findUnique({
      where: { reference },
      select: {
        reference: true,
        status: true,
        amountCents: true,
        currency: true,
        gateway: true,
        tenant: { select: { nameAr: true, name: true, vatNumber: true } },
      },
    });
    if (!order) throw new Error("PAYMENT_ORDER_NOT_FOUND");
    const gateway = getGateway();
    return NextResponse.json({ order, gateway: { id: gateway.id, label: gateway.label } });
  } catch (error) {
    return apiError(error);
  }
}
