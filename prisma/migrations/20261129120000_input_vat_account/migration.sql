-- حساب مستقل لضريبة المدخلات حتى لا تُستنتج من المخزون/المصروفات في الإقرار.
INSERT INTO "Account" ("id", "tenantId", "code", "name", "nameAr", "type", "nature", "isSystem", "isActive", "createdAt", "updatedAt")
SELECT gen_random_uuid(), t."id", '2250', 'Input VAT', 'ضريبة القيمة المضافة المدخلات', 'ASSET', 'DEBIT', true, true, NOW(), NOW()
FROM "Tenant" t
WHERE NOT EXISTS (
  SELECT 1 FROM "Account" a WHERE a."tenantId" = t."id" AND a."code" = '2250'
);
