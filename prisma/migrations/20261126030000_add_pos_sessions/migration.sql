-- جلسات الكاشير: إقرار ختامي بمطابقة كشف الصندوق، لا تُحذف ولا تُعدَّل بعد الختام.
CREATE TYPE "PosSessionStatus" AS ENUM ('OPEN', 'CLOSED');

CREATE TABLE "PosSession" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "number" VARCHAR(63) NOT NULL,
    "businessDate" VARCHAR(10) NOT NULL,
    "status" "PosSessionStatus" NOT NULL DEFAULT 'OPEN',
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3) NULL,
    "closedById" UUID NULL,
    "expectedOpening" DECIMAL(14,2) NULL,
    "expectedInflow" DECIMAL(14,2) NULL,
    "expectedOutflow" DECIMAL(14,2) NULL,
    "expectedClosing" DECIMAL(14,2) NULL,
    "declaredCash" DECIMAL(14,2) NULL,
    "difference" DECIMAL(14,2) NULL,
    "differenceReason" VARCHAR(300) NULL,
    "fingerprint" CHAR(64) NULL,
    "statementEntries" INTEGER NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PosSession_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PosSession_tenantId_branchId_userId_businessDate_key"
    ON "PosSession"("tenantId", "branchId", "userId", "businessDate");
CREATE UNIQUE INDEX "PosSession_tenantId_number_key" ON "PosSession"("tenantId", "number");
CREATE INDEX "PosSession_tenantId_branchId_businessDate_idx"
    ON "PosSession"("tenantId", "branchId", "businessDate");
CREATE INDEX "PosSession_tenantId_userId_status_idx"
    ON "PosSession"("tenantId", "userId", "status");

ALTER TABLE "PosSession" ADD CONSTRAINT "PosSession_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PosSession" ADD CONSTRAINT "PosSession_branchId_fkey"
    FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PosSession" ADD CONSTRAINT "PosSession_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PosSession" ADD CONSTRAINT "PosSession_closedById_fkey"
    FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
