-- عضوية المستخدمين في الشركات + دعم تبديل الشركة النشطة
CREATE TABLE "UserTenant" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserTenant_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "UserTenant_userId_tenantId_key" ON "UserTenant"("userId", "tenantId");
CREATE INDEX "UserTenant_tenantId_idx" ON "UserTenant"("tenantId");

ALTER TABLE "UserTenant" ADD CONSTRAINT "UserTenant_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserTenant" ADD CONSTRAINT "UserTenant_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- كل مستخدم موجود يصبح عضواً في شركته الحالية حتى لا يتأثر الدخول بعد الترقية
INSERT INTO "UserTenant" ("id", "userId", "tenantId", "isActive", "createdAt")
SELECT md5(random()::text || clock_timestamp()::text)::uuid, "id", "tenantId", true, CURRENT_TIMESTAMP FROM "User"
ON CONFLICT ("userId", "tenantId") DO NOTHING;
