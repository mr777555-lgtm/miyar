import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function source(path: string): string {
  return readFileSync(path, "utf8");
}

function modelBlock(schema: string, name: string): string {
  const start = schema.indexOf(`model ${name} {`);
  assert.notEqual(start, -1, `لم يُعثر على النموذج ${name}`);
  const end = schema.indexOf("\n}", start);
  assert.notEqual(end, -1);
  return schema.slice(start, end);
}

function main() {
  const schema = source("prisma/schema.prisma");
  const migration = source("prisma/migrations/20261130090000_add_zatca_certificate_creator/migration.sql");
  const route = source("src/app/api/zatca/onboarding/route.ts");

  const certificate = modelBlock(schema, "ZATCACertificate");
  assert.match(certificate, /createdById\s+String\?\s+@db\.Uuid/);
  assert.match(
    certificate,
    /createdBy\s+User\?\s+@relation\("ZATCACertificateCreator", fields: \[createdById\], references: \[id\], onDelete: SetNull\)/,
  );
  assert.match(certificate, /@@index\(\[tenantId, createdById\]\)/);
  const user = modelBlock(schema, "User");
  assert.match(user, /zatcaCertificatesCreated\s+ZATCACertificate\[\]\s+@relation\("ZATCACertificateCreator"\)/);

  assert.match(migration, /ADD COLUMN "createdById" UUID/);
  assert.match(migration, /CREATE INDEX "ZATCACertificate_tenantId_createdById_idx"/);
  assert.match(
    migration,
    /ADD CONSTRAINT "ZATCACertificate_createdById_fkey" FOREIGN KEY \("createdById"\) REFERENCES "User"\("id"\) ON DELETE SET NULL ON UPDATE CASCADE/,
  );

  // بيانات الاعتماد تُضاف من حساب الموظف المخول، ولا يُقبل مُدخل من العميل.
  assert.match(route, /requireAuth\(\["ADMIN"\], \{ capability: "zatca\.manage" \}\)/);
  assert.match(route, /assertOwned\(user\.tenantId, \{ branch: \[parsed\.data\.branchId\] \}\)/);
  const requestSchema = route.slice(route.indexOf("const schema = z.object({"), route.indexOf("});\n", route.indexOf("const schema")));
  assert.doesNotMatch(requestSchema, /createdBy/);
  const createBlock = route.slice(route.indexOf("create: {"), route.indexOf("});\n", route.indexOf("create: {")));
  assert.match(createBlock, /createdById: user\.id/);
  assert.doesNotMatch(createBlock, /createdById: parsed\.data/);
  const updateBlock = route.slice(route.indexOf("update: certificateData"), route.indexOf("create: {"));
  assert.doesNotMatch(updateBlock, /createdById/);

  console.log("✅ تتبع مُدخل بيانات اعتمad ZATCA: النموذج والهجرة والمسار");
}

main();
