-- سندات القبض والصرف + عدّاد مستندات ذري
CREATE TYPE "VoucherType" AS ENUM ('RECEIPT', 'PAYMENT');
CREATE TYPE "VoucherStatus" AS ENUM ('POSTED', 'CANCELLED');

CREATE TABLE "DocumentCounter" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "key" VARCHAR(40) NOT NULL,
    "lastValue" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocumentCounter_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Voucher" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "type" "VoucherType" NOT NULL,
    "number" VARCHAR(40) NOT NULL,
    "date" DATE NOT NULL,
    "accountId" UUID NOT NULL,
    "counterAccountId" UUID NOT NULL,
    "customerId" UUID NULL,
    "partyName" VARCHAR(160) NOT NULL,
    "amount" DECIMAL(15, 2) NOT NULL,
    "method" "PaymentMethod" NOT NULL DEFAULT 'CASH',
    "reference" VARCHAR(120) NULL,
    "description" TEXT NULL,
    "status" "VoucherStatus" NOT NULL DEFAULT 'POSTED',
    "journalEntryId" UUID NULL,
    "createdById" UUID NULL,
    "cancelledAt" TIMESTAMP(3) NULL,
    "cancelReason" TEXT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Voucher_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DocumentCounter_tenantId_key_key" ON "DocumentCounter"("tenantId", "key");

CREATE UNIQUE INDEX "Voucher_tenantId_number_key" ON "Voucher"("tenantId", "number");
CREATE UNIQUE INDEX "Voucher_journalEntryId_key" ON "Voucher"("journalEntryId");
CREATE INDEX "Voucher_tenantId_date_idx" ON "Voucher"("tenantId", "date");
CREATE INDEX "Voucher_tenantId_type_status_idx" ON "Voucher"("tenantId", "type", "status");

ALTER TABLE "DocumentCounter" ADD CONSTRAINT "DocumentCounter_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Voucher" ADD CONSTRAINT "Voucher_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Voucher" ADD CONSTRAINT "Voucher_accountId_fkey"
    FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Voucher" ADD CONSTRAINT "Voucher_counterAccountId_fkey"
    FOREIGN KEY ("counterAccountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Voucher" ADD CONSTRAINT "Voucher_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Voucher" ADD CONSTRAINT "Voucher_journalEntryId_fkey"
    FOREIGN KEY ("journalEntryId") REFERENCES "JournalEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Voucher" ADD CONSTRAINT "Voucher_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
