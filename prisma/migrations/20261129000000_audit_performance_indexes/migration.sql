-- فهارس مرشحات/فرز ساخنة ظهرت في المراجعة الشاملة.
CREATE INDEX "Invoice_tenantId_branchId_createdAt_idx" ON "Invoice"("tenantId", "branchId", "createdAt");
CREATE INDEX "Invoice_tenantId_status_issueDate_idx" ON "Invoice"("tenantId", "status", "issueDate");
CREATE INDEX "InvoicePayment_paidAt_idx" ON "InvoicePayment"("paidAt");
CREATE INDEX "JournalEntry_tenantId_status_date_idx" ON "JournalEntry"("tenantId", "status", "date");
CREATE INDEX "AuditLog_tenantId_action_createdAt_idx" ON "AuditLog"("tenantId", "action", "createdAt");
CREATE INDEX "AuditLog_tenantId_entity_createdAt_idx" ON "AuditLog"("tenantId", "entity", "createdAt");
CREATE INDEX "SecurityEvent_type_source_createdAt_idx" ON "SecurityEvent"("type", "source", "createdAt");

-- بحث POS المكتوب: contains/insensitive على أسماء الأصناف.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX "Product_name_trgm_idx" ON "Product" USING gin ("name" gin_trgm_ops);
CREATE INDEX "Product_nameAr_trgm_idx" ON "Product" USING gin ("nameAr" gin_trgm_ops);
CREATE INDEX "Product_sku_trgm_idx" ON "Product" USING gin ("sku" gin_trgm_ops);
CREATE INDEX "Product_barcode_trgm_idx" ON "Product" USING gin ("barcode" gin_trgm_ops);
