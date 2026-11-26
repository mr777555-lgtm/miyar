-- قيود صلاحيات أدق لكل (فرع/جهاز EGS، دور) فوق مصفوفة الشركة.
-- الغياب = لا قيود فرعية؛ الوجود = تقاطع صارم مع مصفوفة الشركة (لا منح صلاحية جديدة).
CREATE TABLE "BranchCapability" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "role" "UserRole" NOT NULL,
    "capabilities" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" UUID NULL,

    CONSTRAINT "BranchCapability_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BranchCapability_tenantId_branchId_role_key"
    ON "BranchCapability"("tenantId", "branchId", "role");
CREATE INDEX "BranchCapability_tenantId_branchId_idx"
    ON "BranchCapability"("tenantId", "branchId");

ALTER TABLE "BranchCapability" ADD CONSTRAINT "BranchCapability_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BranchCapability" ADD CONSTRAINT "BranchCapability_branchId_fkey"
    FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BranchCapability" ADD CONSTRAINT "BranchCapability_updatedById_fkey"
    FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
