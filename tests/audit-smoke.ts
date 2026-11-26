import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { auditCsv, type AuditRow } from "../src/lib/security/audit-log";

function source(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

function main() {
  const row: AuditRow = {
    id: "a1",
    createdAt: new Date("2026-11-27T10:20:30.000Z"),
    tenantId: "t1",
    userId: "u1",
    action: "JOURNAL_POSTED",
    entity: "JournalEntry",
    entityId: "je1",
    changes: 'قال "مرحباً"\nسطر جديد',
    ipAddress: "127.0.0.1",
    userAgent: "test-agent",
  };
  const csv = auditCsv([row, { ...row, action: "=HYPERLINK(\"http://x\")" }]);
  assert.equal(csv.startsWith("\uFEFF"), true, "BOM مطلوب لفتح CSV بالعربية");
  assert.match(csv, /التاريخ \(UTC\),الإجراء,الكيان/);
  assert.match(csv, /قال ""مرحباً"" سطر جديد/);
  assert.equal(csv.split("\r\n").length, 4, "صف واحد لكل حدث بلا أسطر مكسورة");
  assert.match(csv, /"'=HYPERLINK/, "صيغ CSV لا تُنفَّذ عند فتح الملف");

  const route = source("src/app/api/audit/export/route.ts");
  for (const pattern of [
    'requireAuth(["ADMIN"]',
    "requirePlatformAdmin(user)",
    "parseRange(",
    "MAX_ROWS",
    "structuredWhere",
    "eventsWhere",
    "AUDIT_EXPORTED",
  ]) {
    assert.match(route, new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `مفقود في تصدير التدقيق: ${pattern}`);
  }
  for (const path of [
    "src/app/api/accounting/journal/route.ts",
    "src/app/api/users/route.ts",
    "src/app/api/permissions/route.ts",
  ]) {
    assert.match(source(path), /logTxAudit\(tx,/, `أثر التدقيق مفقود في ${path}`);
  }
  assert.match(source("src/components/security/SecurityCenter.tsx"), /exportAudit\(\)/);

  console.log("audit-smoke: ok");
}

main();
