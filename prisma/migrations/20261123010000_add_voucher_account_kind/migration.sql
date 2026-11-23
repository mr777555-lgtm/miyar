-- تمييز مستقل لمصدر النقد في السند: صندوق نقدي / حساب بنكي
CREATE TYPE "VoucherAccountKind" AS ENUM ('CASH', 'BANK');

ALTER TABLE "Voucher"
  ADD COLUMN "accountKind" "VoucherAccountKind" NOT NULL DEFAULT 'CASH',
  ADD COLUMN "branchId" UUID NULL;

CREATE INDEX "Voucher_branchId_idx" ON "Voucher"("branchId");
CREATE INDEX "Voucher_tenantId_branchId_createdById_date_idx" ON "Voucher"("tenantId", "branchId", "createdById", "date");

ALTER TABLE "Voucher"
  ADD CONSTRAINT "Voucher_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
