import { randomBytes, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { getGateway } from "@/lib/payments/gateway";
import { prisma } from "@/lib/prisma";
import { requireAuth, requirePlatformAdmin } from "@/lib/rbac";
import { logRequestEvent, logTxEvent } from "@/lib/security/audit";
import { assertTenantAccess } from "@/lib/tenants";
import { subscriptionSelect, toSubscriptionView } from "@/lib/subscriptions";
import { openZatcaSecret } from "@/lib/zatca/secrets";
import type { ProvisionedCredential } from "@/lib/payments/provision";

const createSchema = z.object({
  tenantId: z.string().uuid().optional(),
  amountCents: z.coerce.number().int().min(0).max(100_000_000).optional(),
});

/** بيانات الاعتماد المخزَّنة قد تتلف؛ لا يُفشل عرض الحالة بسببها ولا يُعاد نصها الخام. */
function safeCredentials(cipher: string | null | undefined): ProvisionedCredential[] {
  if (!cipher) return [];
  try {
    const parsed: unknown = JSON.parse(openZatcaSecret(cipher) ?? "[]");
    return Array.isArray(parsed) ? (parsed as ProvisionedCredential[]) : [];
  } catch {
    return [];
  }
}

/** حالة الاشتراك للشركة النشطة — أو لأي شركة عند مدير المنصة فقط */
export async function GET(request: Request) {
  try {
    const user = await requireAuth(undefined, { allowInactive: true });
    const requested = new URL(request.url).searchParams.get("tenantId");
    const tenantId = requested ?? user.activeTenantId ?? user.tenantId;
    if (requested && requested !== (user.activeTenantId ?? user.tenantId)) {
      requirePlatformAdmin(user);
    }
    await assertTenantAccess(user.id, tenantId, Boolean(user.isPlatformAdmin));

    const [tenant, subscription, orders] = await Promise.all([
      prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { id: true, name: true, nameAr: true, vatNumber: true, status: true },
      }),
      prisma.subscription.findUnique({ where: { tenantId }, select: subscriptionSelect }),
      prisma.paymentOrder.findMany({
        where: { tenantId },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          reference: true,
          status: true,
          amountCents: true,
          currency: true,
          gateway: true,
          createdAt: true,
          paidAt: true,
          credentialsCipher: true,
        },
      }),
    ]);
    if (!tenant) throw new Error("TENANT_NOT_FOUND");

    const paid = orders.find((order) => order.status === "PAID" && order.credentialsCipher);
    const credentials = user.isPlatformAdmin && paid ? safeCredentials(paid.credentialsCipher) : [];

    const gateway = getGateway();
    return NextResponse.json({
      tenant,
      subscription: toSubscriptionView(subscription),
      orders: orders.map(({ credentialsCipher: _secret, ...order }) => order),
      credentials,
      gateway: { id: gateway.id, label: gateway.label, external: gateway.external },
      warnings: [
        "المحاكي المحلي لا يحصّل أي مبلغ ولا يتصل بأي جهة.",
        "ربط مزوّد دفع حقيقي يتطلب إعداداته وتوقيع Webhook الخاص به — لم يُضف بعد.",
      ],
    });
  } catch (error) {
    return apiError(error);
  }
}

/** مدير المنصة وحده يبدأ طلب دفع لتفعيل شركة */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(["ADMIN"], { allowInactive: true });
    requirePlatformAdmin(user);
    const parsed = createSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 422 });

    const tenantId = parsed.data.tenantId ?? user.activeTenantId ?? user.tenantId;
    await assertTenantAccess(user.id, tenantId, true);
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, nameAr: true, name: true, status: true },
    });
    if (!tenant) throw new Error("TENANT_NOT_FOUND");
    if (tenant.status === "SUSPENDED") throw new Error("TENANT_SUSPENDED");

    const gateway = getGateway();
    const pending = await prisma.paymentOrder.findFirst({
      where: { tenantId, status: "PENDING" },
      orderBy: { createdAt: "desc" },
      select: { id: true, reference: true, amountCents: true, currency: true, gateway: true },
    });
    if (pending) {
      const checkout = await gateway.createCheckout({
        reference: pending.reference,
        amountCents: pending.amountCents,
        currency: pending.currency,
        tenantName: tenant.nameAr ?? tenant.name,
      });
      return NextResponse.json({ order: pending, checkout });
    }

    const amountCents =
      parsed.data.amountCents ??
      Number(process.env.SUBSCRIPTION_PRICE_CENTS ?? "0");
    const order = await prisma.$transaction(async (tx) => {
      const created = await tx.paymentOrder.create({
        data: {
          tenantId,
          reference: `PO-${randomBytes(10).toString("hex").toUpperCase()}`,
          idempotencyKey: randomUUID(),
          amountCents,
          currency: "SAR",
          gateway: gateway.id,
          createdById: user.id,
        },
      });
      await tx.subscription.upsert({
        where: { tenantId },
        update: { status: "PENDING", paymentOrderId: created.id, gateway: created.gateway },
        create: {
          tenantId,
          status: "PENDING",
          plan: "LOCAL",
          amountCents,
          currency: "SAR",
          gateway: created.gateway,
          paymentOrderId: created.id,
        },
      });
      await logTxEvent(tx, {
        type: "PAYMENT_ORDER_CREATED",
        severity: "info",
        detail: `طلب دفع للشركة ${tenantId} عبر ${created.gateway}`,
        source: "api",
        tenantId,
      });
      return created;
    });

    const checkout = await gateway.createCheckout({
      reference: order.reference,
      amountCents: order.amountCents,
      currency: order.currency,
      tenantName: tenant.nameAr ?? tenant.name,
    });
    await logRequestEvent({
      type: "PAYMENT_CHECKOUT_CREATED",
      severity: "info",
      detail: `طلب دفع ${order.reference}`,
      source: "api",
      tenantId,
    });
    return NextResponse.json({ order, checkout }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
