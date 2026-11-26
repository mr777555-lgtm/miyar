-- CreateIndex
CREATE INDEX "Invoice_tenantId_branchId_icv_idx" ON "Invoice"("tenantId", "branchId", "icv");

-- CreateIndex
CREATE INDEX "Stock_tenantId_branchId_idx" ON "Stock"("tenantId", "branchId");
