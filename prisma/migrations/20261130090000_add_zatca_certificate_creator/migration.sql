-- AlterTable
ALTER TABLE "ZATCACertificate" ADD COLUMN "createdById" UUID;

-- CreateIndex
CREATE INDEX "ZATCACertificate_tenantId_createdById_idx" ON "ZATCACertificate"("tenantId", "createdById");

-- AddForeignKey
ALTER TABLE "ZATCACertificate" ADD CONSTRAINT "ZATCACertificate_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
