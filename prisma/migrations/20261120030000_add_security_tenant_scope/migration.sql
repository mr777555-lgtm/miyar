-- عزل أحداث الأمان وقواعد جدار الحماية حسب المؤسسة
ALTER TABLE "SecurityEvent" ADD COLUMN "tenantId" UUID;
CREATE INDEX "SecurityEvent_tenantId_createdAt_idx" ON "SecurityEvent"("tenantId", "createdAt");

ALTER TABLE "FirewallRule" ADD COLUMN "tenantId" UUID;
DROP INDEX "FirewallRule_value_key";
CREATE UNIQUE INDEX "FirewallRule_tenantId_value_key" ON "FirewallRule"("tenantId", "value");
