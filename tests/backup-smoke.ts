import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  DEFAULT_RETENTION_DAYS,
  backupFileName,
  expiredBackups,
  fileTimestamp,
  isBackupFileName,
  parseDatabaseUrl,
  safeBackupPath,
  toolEnv,
} from "../src/lib/backup";

function runCli(args: string[], env: Record<string, string>) {
  return spawnSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", "scripts/backup.ts", ...args], {
    cwd: path.resolve(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")),
    env: { ...process.env, ...env },
    encoding: "utf8",
  });
}

function main() {
  const conn = parseDatabaseUrl("postgresql://miyar:p%40ss%3Aword@127.0.0.1:5432/zatca_pos?schema=public");
  assert.deepEqual(conn, {
    host: "127.0.0.1", port: "5432", user: "miyar", password: "p@ss:word", database: "zatca_pos",
  });
  assert.equal(toolEnv(conn).PGPASSWORD, "p@ss:word");
  assert.throws(() => parseDatabaseUrl("https://example.com/db"), /BACKUP_DATABASE_URL_INVALID/);
  assert.throws(() => parseDatabaseUrl("postgresql://u@h"), /BACKUP_DATABASE_URL_INCOMPLETE/);

  const now = new Date("2026-11-27T12:34:56.000Z");
  const name = backupFileName(now, conn.database);
  assert.equal(name, "zatca_pos_20261127T123456Z.dump");
  assert.equal(isBackupFileName(name), true);
  assert.equal(isBackupFileName("../escape.dump"), false);
  assert.equal(isBackupFileName("zatca_pos_20261345T123456Z.dump"), false);
  assert.equal(fileTimestamp(name)!.toISOString(), now.toISOString());
  assert.equal(DEFAULT_RETENTION_DAYS, 2190);

  const dir = mkdtempSync(path.join(tmpdir(), "miyar-backup-"));
  try {
    assert.equal(path.dirname(safeBackupPath(dir, name)), path.resolve(dir));
    assert.throws(() => safeBackupPath(dir, "../outside.dump"), /BACKUP_NAME_INVALID/);

    const old = backupFileName(new Date(now.getTime() - 2200 * 86_400_000));
    const fresh = backupFileName(new Date(now.getTime() - 30 * 86_400_000));
    assert.deepEqual(expiredBackups([fresh, old, "notes.txt"], now), [old]);
    assert.deepEqual(expiredBackups([old], now, 5000), []);

    const env = {
      DIRECT_URL: "postgresql://miyar:p%40ss%3Aword@127.0.0.1:5432/zatca_pos",
      BACKUP_DIR: dir,
      PG_DUMP_PATH: "",
      PG_RESTORE_PATH: "",
    };
    const backup = runCli(["backup", "--dry-run"], env);
    assert.equal(backup.status, 0, backup.stderr);
    const summary = JSON.parse(backup.stdout);
    assert.equal(summary.command, "backup");
    assert.equal(summary.retentionDays, DEFAULT_RETENTION_DAYS);
    assert.equal(backup.stdout.includes("p@ss:word"), false, "أسرار الاتصال لا تظهر في الإخراج");

    const restoreDry = runCli(["restore", "--file", name, "--confirm", "--dry-run"], env);
    assert.equal(restoreDry.status, 0, restoreDry.stderr);
    assert.equal(JSON.parse(restoreDry.stdout).safetyBackupFirst, true);

    const escape = runCli(["restore", "--file", "../outside.dump", "--confirm"], env);
    assert.equal(escape.status, 1);
    assert.match(escape.stderr, /BACKUP_NAME_INVALID/);

    const missingConfirm = runCli(["restore", "--file", name], env);
    assert.equal(missingConfirm.status, 1);
    assert.match(missingConfirm.stderr, /RESTORE_CONFIRM_REQUIRED/);

    const list = runCli(["list"], env);
    assert.equal(list.status, 0, list.stderr);
    assert.equal(list.stdout.trim(), "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const gitignore = readFileSync(new URL("../.gitignore", import.meta.url), "utf8");
  assert.match(gitignore, /^backups\/$/m, "نسخ قاعدة البيانات لا تُ-add إلى Git");

  const deploy = readFileSync(new URL("../docs/DEPLOY.md", import.meta.url), "utf8");
  assert.match(deploy, /BACKUP_RETENTION_DAYS/);
  assert.match(deploy, /RPO/);
  assert.match(deploy, /RTO/);

  console.log("✅ Backup: رابط آمن + احتفاظ 6 سنوات + مسار محصور + استعادة بنسخة أمان: OK");
}

try {
  main();
} catch (error) {
  console.error(error);
  process.exit(1);
}
