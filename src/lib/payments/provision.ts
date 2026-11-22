/**
 * إتمام الدفع وتفعيل الشركة: ينشئ حسابات المدير والمحاسب أمين الصندوق
 * ويمنحهم العضوية داخل الشركة، ثم يفعّل الاشتراك ذرياً.
 * المدير المنصة فقط من يستطيع بدء الطلب؛ Webhook يحتاج توقيعاً صالحاً.
 */

import { randomBytes } from "node:crypto";
import type { UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { logTxEvent } from "@/lib/security/audit";
import { openZatcaSecret, sealZatcaSecret } from "@/lib/zatca/secrets";

export type ProvisionedCredential = {
  role: UserRole;
  name: string;
  email: string;
  password: string;
};

export type ProvisionResult = {
  reference: string;
  tenantId: string;
  orderId: string;
  credentials: ProvisionedCredential[];
};

const ROLES: Array<{ role: UserRole; label: string; prefix: string }> = [
  { role: "ADMIN", label: "مدير الشركة", prefix: "admin" },
  { role: "ACCOUNTANT", label: "محاسب الشركة", prefix: "accountant" },
  { role: "CASHIER", label: "أمين الصندوق", prefix: "cashier" },
];

function durationDays(): number {
  const parsed = Number(process.env.SUBSCRIPTION_DURATION_DAYS ?? "365");
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 365;
}

export async function completePayment(reference: string): Promise<ProvisionResult> {
  const order = await prisma.paymentOrder.findUnique({ where: { reference } });
  if (!order) throw new Error("PAYMENT_ORDER_NOT_FOUND");
  if (order.status === "PAID") {
    const saved = openZatcaSecret(order.credentialsCipher);
    const credentials = saved ? (JSON.parse(saved) as ProvisionedCredential[]) : [];
    return { reference, tenantId: order.tenantId, orderId: order.id, credentials };
  }
  if (order.status !== "PENDING") throw new Error("PAYMENT_ORDER_NOT_PENDING");

  return prisma.$transaction(async (tx) => {
    const claimed = await tx.paymentOrder.updateMany({
      where: { id: order.id, status: "PENDING" },
      data: { status: "PAID", paidAt: new Date() },
    });
    if (claimed.count === 0) {
      const current = await tx.paymentOrder.findUniqueOrThrow({ where: { id: order.id } });
      const saved = openZatcaSecret(current.credentialsCipher);
      return {
        reference,
        tenantId: current.tenantId,
        orderId: current.id,
        credentials: saved ? (JSON.parse(saved) as ProvisionedCredential[]) : [],
      };
    }

    const tenant = await tx.tenant.findUniqueOrThrow({
      where: { id: order.tenantId },
      select: { id: true, vatNumber: true, nameAr: true, name: true, status: true },
    });
    const branch = await tx.branch.findFirst({
      where: { tenantId: tenant.id },
      orderBy: { code: "asc" },
      select: { id: true },
    });
    if (!branch) throw new Error("NO_ACTIVE_BRANCH");

    const credentials: ProvisionedCredential[] = [];
    for (const item of ROLES) {
      const email = `${item.prefix}+${tenant.vatNumber}@company.miyaar.local`;
      const password = randomBytes(18).toString("base64url");
      const passwordHash = await bcrypt.hash(password, 12);
      const user = await tx.user.upsert({
        where: { email },
        update: {
          name: `${item.label} — ${tenant.nameAr ?? tenant.name}`,
          role: item.role,
          tenantId: tenant.id,
          branchId: branch.id,
          passwordHash,
          isActive: true,
        },
        create: {
          name: `${item.label} — ${tenant.nameAr ?? tenant.name}`,
          email,
          role: item.role,
          tenantId: tenant.id,
          branchId: branch.id,
          passwordHash,
          isActive: true,
        },
        select: { id: true },
      });
      await tx.userTenant.upsert({
        where: { userId_tenantId: { userId: user.id, tenantId: tenant.id } },
        update: { isActive: true },
        create: { userId: user.id, tenantId: tenant.id, isActive: true },
      });
      credentials.push({ role: item.role, name: item.label, email, password });
    }

    if (order.createdById) {
      await tx.userTenant.upsert({
        where: { userId_tenantId: { userId: order.createdById, tenantId: tenant.id } },
        update: { isActive: true },
        create: { userId: order.createdById, tenantId: tenant.id, isActive: true },
      });
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + durationDays() * 86_400_000);
    await tx.subscription.upsert({
      where: { tenantId: tenant.id },
      update: {
        status: "ACTIVE",
        plan: "LOCAL",
        amountCents: order.amountCents,
        currency: order.currency,
        gateway: order.gateway,
        paymentOrderId: order.id,
        startsAt: now,
        expiresAt,
        activatedAt: now,
      },
      create: {
        tenantId: tenant.id,
        status: "ACTIVE",
        plan: "LOCAL",
        amountCents: order.amountCents,
        currency: order.currency,
        gateway: order.gateway,
        paymentOrderId: order.id,
        startsAt: now,
        expiresAt,
        activatedAt: now,
      },
    });
    await tx.tenant.update({
      where: { id: tenant.id },
      data: { status: tenant.status === "SUSPENDED" ? "SUSPENDED" : "ACTIVE" },
    });
    await tx.paymentOrder.update({
      where: { id: order.id },
      data: { credentialsCipher: sealZatcaSecret(JSON.stringify(credentials)) },
    });
    await logTxEvent(tx, {
      type: "SUBSCRIPTION_ACTIVATED",
      severity: "warning",
      detail: `تم تفعيل الشركة ${tenant.vatNumber} وإنشاء 3 حسابات`,
      source: "api",
      tenantId: tenant.id,
    });

    return { reference, tenantId: tenant.id, orderId: order.id, credentials };
  });
}
