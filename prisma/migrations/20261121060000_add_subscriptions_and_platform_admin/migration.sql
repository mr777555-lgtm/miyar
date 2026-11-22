-- الاشتراكات + المتحكم الوحيد في الصلاحيات
CREATE TYPE "SubscriptionStatus" AS ENUM ('NONE', 'PENDING', 'ACTIVE', 'EXPIRED', 'CANCELLED');
CREATE TYPE "PaymentOrderStatus" AS ENUM ('PENDING', 'PAID', 'FAILED', 'CANCELLED');

ALTER TABLE "User" ADD COLUMN "isPlatformAdmin" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "Subscription" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'NONE',
    "plan" TEXT NOT NULL DEFAULT 'LOCAL',
    "amountCents" INTEGER NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "gateway" TEXT NOT NULL DEFAULT 'mock',
    "paymentOrderId" UUID NULL,
    "startsAt" TIMESTAMP(3) NULL,
    "expiresAt" TIMESTAMP(3) NULL,
    "activatedAt" TIMESTAMP(3) NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PaymentOrder" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "reference" VARCHAR(80) NOT NULL,
    "idempotencyKey" VARCHAR(120) NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "status" "PaymentOrderStatus" NOT NULL DEFAULT 'PENDING',
    "gateway" TEXT NOT NULL DEFAULT 'mock',
    "createdById" UUID NULL,
    "credentialsCipher" TEXT NULL,
    "paidAt" TIMESTAMP(3) NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentOrder_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Subscription_tenantId_key" ON "Subscription"("tenantId");
CREATE UNIQUE INDEX "Subscription_paymentOrderId_key" ON "Subscription"("paymentOrderId");
CREATE UNIQUE INDEX "PaymentOrder_reference_key" ON "PaymentOrder"("reference");
CREATE UNIQUE INDEX "PaymentOrder_idempotencyKey_key" ON "PaymentOrder"("idempotencyKey");
CREATE INDEX "PaymentOrder_tenantId_status_idx" ON "PaymentOrder"("tenantId", "status");

ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_paymentOrderId_fkey"
    FOREIGN KEY ("paymentOrderId") REFERENCES "PaymentOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PaymentOrder" ADD CONSTRAINT "PaymentOrder_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PaymentOrder" ADD CONSTRAINT "PaymentOrder_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- حساب مِعْيار الأساسي هو المتحكم الوحيد؛ لا تمنح هذه الصلاحية من أي واجهة.
UPDATE "User" SET "isPlatformAdmin" = true WHERE "email" = 'admin@zatca-pos.local';

-- الشركة التجريبية الحالية تعمل بالفعل: تُسجَّل باشتراك محلي مفعّل لمدة عام.
INSERT INTO "Subscription"
    ("id", "tenantId", "status", "plan", "amountCents", "currency", "gateway", "startsAt", "expiresAt", "activatedAt", "createdAt", "updatedAt")
SELECT
    md5(random()::text || clock_timestamp()::text)::uuid,
    "id", 'ACTIVE', 'SEED', 0, 'SAR', 'seed', CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP + INTERVAL '365 days', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Tenant"
WHERE "vatNumber" = '300000000000003'
ON CONFLICT ("tenantId") DO NOTHING;

-- أي شركة أخرى كانت موجودة قبل الترقية تُفعّل أيضاً حتى لا تُقفل البيانات القديمة.
INSERT INTO "Subscription"
    ("id", "tenantId", "status", "plan", "amountCents", "currency", "gateway", "startsAt", "expiresAt", "activatedAt", "createdAt", "updatedAt")
SELECT
    md5(random()::text || clock_timestamp()::text)::uuid,
    "id", 'ACTIVE', 'LEGACY', 0, 'SAR', 'migration', CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP + INTERVAL '365 days', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Tenant"
WHERE "vatNumber" <> '300000000000003'
ON CONFLICT ("tenantId") DO NOTHING;
