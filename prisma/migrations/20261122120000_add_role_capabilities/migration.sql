-- مصفوفة صلاحيات قابلة للتخصيص لكل شركة/دور — المتحكم الوحيد فقط يديرها
CREATE TABLE "RoleCapability" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "role" "UserRole" NOT NULL,
    "capabilities" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" UUID NULL,

    CONSTRAINT "RoleCapability_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RoleCapability_tenantId_role_key" ON "RoleCapability"("tenantId", "role");
CREATE INDEX "RoleCapability_tenantId_idx" ON "RoleCapability"("tenantId");

ALTER TABLE "RoleCapability" ADD CONSTRAINT "RoleCapability_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RoleCapability" ADD CONSTRAINT "RoleCapability_updatedById_fkey"
    FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- لا تُزرع صفوف افتراضية: الغياب يعني استخدام القيم الافتراضية في الكود،
-- وحين يضبط المتحكم دوراً يُنشأ سجل صريح له.
