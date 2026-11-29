-- AddForeignKey: كل كشف ينتمي إلى فرع صارم، كالسندات تماماً
ALTER TABLE "BankStatement" ADD COLUMN "branchId" UUID;

-- نملأ الفرع من المستخدم المستورد قبل فرض القيد؛ أي كشف بلا فرع يُحذف لأنه لا يمكن تقيده
UPDATE "BankStatement" SET "branchId" = "User"."branchId" FROM "User" WHERE "BankStatement"."importedById" = "User"."id" AND "User"."branchId" IS NOT NULL;

DELETE FROM "BankStatement" WHERE "branchId" IS NULL;

ALTER TABLE "BankStatement" ALTER COLUMN "branchId" SET NOT NULL;

ALTER TABLE "BankStatement" ADD CONSTRAINT "BankStatement_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "BankStatement_tenantId_branchId_accountId_periodFrom_idx" ON "BankStatement"("tenantId", "branchId", "accountId", "periodFrom");

DROP INDEX "BankStatement_tenantId_accountId_periodFrom_idx";