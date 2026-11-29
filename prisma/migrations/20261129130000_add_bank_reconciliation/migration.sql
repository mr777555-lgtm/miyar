-- CreateEnum
CREATE TYPE "BankStatementStatus" AS ENUM ('IMPORTED', 'RECONCILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BankStatementLineStatus" AS ENUM ('UNMATCHED', 'MATCHED', 'IGNORED');

-- CreateTable
CREATE TABLE "BankStatement" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "periodFrom" DATE NOT NULL,
    "periodTo" DATE NOT NULL,
    "reference" VARCHAR(120),
    "status" "BankStatementStatus" NOT NULL DEFAULT 'IMPORTED',
    "importedById" UUID NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BankStatement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankStatementLine" (
    "id" UUID NOT NULL,
    "statementId" UUID NOT NULL,
    "lineNumber" INTEGER NOT NULL,
    "bookingDate" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "reference" VARCHAR(120),
    "currency" VARCHAR(3) NOT NULL DEFAULT 'SAR',
    "status" "BankStatementLineStatus" NOT NULL DEFAULT 'UNMATCHED',
    "matchedVoucherId" UUID,
    "matchedById" UUID,
    "matchedAt" TIMESTAMP(3),
    "ignoreReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankStatementLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BankStatement_tenantId_reference_key" ON "BankStatement"("tenantId", "reference");

-- CreateIndex
CREATE INDEX "BankStatement_tenantId_accountId_periodFrom_idx" ON "BankStatement"("tenantId", "accountId", "periodFrom");

-- CreateIndex
CREATE INDEX "BankStatement_tenantId_status_idx" ON "BankStatement"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "BankStatementLine_statementId_lineNumber_key" ON "BankStatementLine"("statementId", "lineNumber");

-- CreateIndex
CREATE UNIQUE INDEX "BankStatementLine_matchedVoucherId_key" ON "BankStatementLine"("matchedVoucherId");

-- CreateIndex
CREATE INDEX "BankStatementLine_statementId_status_idx" ON "BankStatementLine"("statementId", "status");

-- CreateIndex
CREATE INDEX "BankStatementLine_statementId_bookingDate_idx" ON "BankStatementLine"("statementId", "bookingDate");

-- AddForeignKey
ALTER TABLE "BankStatement" ADD CONSTRAINT "BankStatement_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankStatement" ADD CONSTRAINT "BankStatement_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankStatement" ADD CONSTRAINT "BankStatement_importedById_fkey" FOREIGN KEY ("importedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankStatementLine" ADD CONSTRAINT "BankStatementLine_statementId_fkey" FOREIGN KEY ("statementId") REFERENCES "BankStatement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankStatementLine" ADD CONSTRAINT "BankStatementLine_matchedVoucherId_fkey" FOREIGN KEY ("matchedVoucherId") REFERENCES "Voucher"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankStatementLine" ADD CONSTRAINT "BankStatementLine_matchedById_fkey" FOREIGN KEY ("matchedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
