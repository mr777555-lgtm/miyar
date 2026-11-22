import type { Prisma, Subscription, SubscriptionStatus } from "@prisma/client";
import { prisma } from "./prisma";

/** حالة الاشتراك كما تُعرض للواجهة — بدون أي أسرار */
export type SubscriptionView = {
  id: string;
  tenantId: string;
  status: SubscriptionStatus;
  plan: string;
  amountCents: number;
  currency: string;
  gateway: string;
  startsAt: string | null;
  expiresAt: string | null;
  activatedAt: string | null;
  usable: boolean;
};

export const subscriptionSelect = {
  id: true,
  tenantId: true,
  status: true,
  plan: true,
  amountCents: true,
  currency: true,
  gateway: true,
  startsAt: true,
  expiresAt: true,
  activatedAt: true,
} satisfies Prisma.SubscriptionSelect;

/** الاشتراك ساري فقط إذا كان ACTIVE ولم تنتهِ مدته */
export function subscriptionUsable(subscription: Pick<Subscription, "status" | "expiresAt"> | null): boolean {
  if (!subscription || subscription.status !== "ACTIVE") return false;
  if (subscription.expiresAt && subscription.expiresAt.getTime() <= Date.now()) return false;
  return true;
}

type SubscriptionFields = Pick<
  Subscription,
  "id" | "tenantId" | "status" | "plan" | "amountCents" | "currency" | "gateway" | "startsAt" | "expiresAt" | "activatedAt"
>;

export function toSubscriptionView(subscription: SubscriptionFields | null): SubscriptionView | null {
  if (!subscription) return null;
  return {
    id: subscription.id,
    tenantId: subscription.tenantId,
    status: subscription.status,
    plan: subscription.plan,
    amountCents: subscription.amountCents,
    currency: subscription.currency,
    gateway: subscription.gateway,
    startsAt: subscription.startsAt?.toISOString() ?? null,
    expiresAt: subscription.expiresAt?.toISOString() ?? null,
    activatedAt: subscription.activatedAt?.toISOString() ?? null,
    usable: subscriptionUsable(subscription),
  };
}

export async function findSubscription(tenantId: string): Promise<Subscription | null> {
  return prisma.subscription.findUnique({ where: { tenantId } });
}

/** يرمي SUBSCRIPTION_INACTIVE إذا كانت الشركة غير مفعّلة — نقطة المنع المركزية */
export async function assertSubscriptionActive(tenantId: string): Promise<void> {
  const subscription = await findSubscription(tenantId);
  if (!subscriptionUsable(subscription)) throw new Error("SUBSCRIPTION_INACTIVE");
}
