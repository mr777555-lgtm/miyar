-- CreateTable
CREATE TABLE "ExchangeRate" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "rateToSar" DECIMAL(18,6) NOT NULL,
    "effectiveDate" DATE NOT NULL,
    "source" VARCHAR(120) NOT NULL,
    "note" VARCHAR(500),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExchangeRate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExchangeRate_tenantId_currency_effectiveDate_key" ON "ExchangeRate"("tenantId", "currency", "effectiveDate");

-- CreateIndex
CREATE INDEX "ExchangeRate_tenantId_currency_effectiveDate_idx" ON "ExchangeRate"("tenantId", "currency", "effectiveDate");

-- AddForeignKey
ALTER TABLE "ExchangeRate" ADD CONSTRAINT "ExchangeRate_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable: Invoice
ALTER TABLE "Invoice"
    ADD COLUMN "documentCurrency" VARCHAR(3) NOT NULL DEFAULT 'SAR',
    ADD COLUMN "fxRateToSar" DECIMAL(18,6) NOT NULL DEFAULT 1,
    ADD COLUMN "fxEffectiveDate" DATE,
    ADD COLUMN "fxSource" VARCHAR(120),
    ADD COLUMN "documentTotal" DECIMAL(15,2);

-- AlterTable: Quotation
ALTER TABLE "Quotation"
    ADD COLUMN "documentCurrency" VARCHAR(3) NOT NULL DEFAULT 'SAR',
    ADD COLUMN "fxRateToSar" DECIMAL(18,6) NOT NULL DEFAULT 1,
    ADD COLUMN "fxEffectiveDate" DATE,
    ADD COLUMN "fxSource" VARCHAR(120),
    ADD COLUMN "documentTotal" DECIMAL(15,2);

-- AlterTable: SalesOrder
ALTER TABLE "SalesOrder"
    ADD COLUMN "documentCurrency" VARCHAR(3) NOT NULL DEFAULT 'SAR',
    ADD COLUMN "fxRateToSar" DECIMAL(18,6) NOT NULL DEFAULT 1,
    ADD COLUMN "fxEffectiveDate" DATE,
    ADD COLUMN "fxSource" VARCHAR(120),
    ADD COLUMN "documentTotal" DECIMAL(15,2);
