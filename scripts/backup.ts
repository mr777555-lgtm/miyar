/**
 * نسخ احتياطي واستعادة محليان لـ PostgreSQL — بلا اتصال خارجي ولا خدمة مدفوعة.
 * الاستخدام:
 *   npx tsx scripts/backup.ts backup [--dry-run]
 *   npx tsx scripts/backup.ts list
 *   npx tsx scripts/backup.ts prune [--dry-run]
 *   npx tsx scripts/backup.ts restore --file <name.dump> --confirm [--dry-run]
 * كلمة المرور تُمرَّر عبر متغيرات بيئة العملية الفرعية، لا عبر سطر الأوامر أو السجلات.
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import path from "node:path";
import {
  DEFAULT_RETENTION_DAYS,
  backupFileName,
  expiredBackups,
  fileTimestamp,
  parseDatabaseUrl,
  safeBackupPath,
  toolEnv,
} from "../src/lib/backup";

function loadDotEnv(): void {
  const file = path.join(process.cwd(), ".env");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match || process.env[match[1]] !== undefined) continue;
    const value = match[2].replace(/^["']|["']$/g, "");
    process.env[match[1]] = value;
  }
}

function argValue(flag: string): string | null {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? (process.argv[index + 1] ?? null) : null;
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

function backupDir(): string {
  return path.resolve(process.env.BACKUP_DIR || path.join(process.cwd(), "backups"));
}

function resolveTool(envVar: string, binary: string): string | null {
  const override = process.env[envVar];
  if (override) return override;
  const candidates: string[] = [binary];
  if (process.platform === "win32") {
    const root = "C:\\Program Files\\PostgreSQL";
    if (existsSync(root)) {
      for (const version of readdirSync(root)) {
        candidates.push(path.join(root, version, "bin", `${binary}.exe`));
      }
    }
  }
  candidates.push(path.join(process.cwd(), "runtime", "pg", "bin", `${binary}.exe`));
  for (const candidate of candidates) {
    if (candidate === binary) {
      const probe = spawnSync(process.platform === "win32" ? "where" : "which", [binary], { stdio: "ignore" });
      if (probe.status === 0) return binary;
    } else if (existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function sha256(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function envForChild(): NodeJS.ProcessEnv {
  return { ...process.env, ...toolEnv(parseDatabaseUrl(process.env.DIRECT_URL || process.env.DATABASE_URL || "")) };
}

function writeEntry(file: string, entry: Record<string, unknown>): void {
  appendFileSync(file, `${JSON.stringify(entry)}\n`, "utf8");
}

function readNames(): string[] {
  const dir = backupDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((name) => fileTimestamp(name) !== null).sort();
}

function run(command: string): void {
  loadDotEnv();
  const action = command || "backup";
  const env = envForChild();
  const conn = parseDatabaseUrl(process.env.DIRECT_URL || process.env.DATABASE_URL || "");
  const retentionDays = Number(process.env.BACKUP_RETENTION_DAYS || DEFAULT_RETENTION_DAYS);
  if (!Number.isInteger(retentionDays) || retentionDays < 1) throw new Error("BACKUP_RETENTION_INVALID");
  const dir = backupDir();
  const dryRun = hasFlag("--dry-run");

  if (action === "list") {
    for (const name of readNames()) {
      const size = statSync(safeBackupPath(dir, name)).size;
      console.log(`${name}\t${fileTimestamp(name)!.toISOString()}\t${size}`);
    }
    return;
  }

  if (action === "prune") {
    const expired = expiredBackups(readNames(), new Date(), retentionDays);
    if (dryRun) {
      console.log(JSON.stringify({ command: "prune", retentionDays, expired }));
      return;
    }
    for (const name of expired) unlinkSync(safeBackupPath(dir, name));
    writeFileSync(path.join(dir, "prune-log.jsonl"), `${new Date().toISOString()}\t${expired.join(",")}\n`, { flag: "a" });
    console.log(`حُذفت ${expired.length} نسخة تجاوزت ${retentionDays} يوماً`);
    return;
  }

  if (action === "restore") {
    const name = argValue("--file");
    if (!name) throw new Error("RESTORE_FILE_REQUIRED");
    const target = safeBackupPath(dir, name); // يرفض أي اسم غير صارم أو مسار متسرب
    if (!hasFlag("--confirm")) throw new Error("RESTORE_CONFIRM_REQUIRED");
    if (dryRun) {
      console.log(JSON.stringify({ command: "restore", file: name, safetyBackupFirst: true, exists: existsSync(target) }));
      return;
    }
    if (!existsSync(target) || statSync(target).size === 0) throw new Error("RESTORE_FILE_MISSING");
    const dumpTool = resolveTool("PG_DUMP_PATH", "pg_dump");
    const restoreTool = resolveTool("PG_RESTORE_PATH", "pg_restore");
    if (!dumpTool || !restoreTool) throw new Error("PG_TOOLS_MISSING");
    mkdirSync(dir, { recursive: true });

    // نسخة أمان إلزامية قبل أي استعادة، حتى لا تُفقد حالة سابقة.
    const safetyName = backupFileName(new Date(), conn.database);
    const safetyPath = safeBackupPath(dir, safetyName);
    const dumpArgs = ["--format=custom", "--no-owner", "--no-privileges", "--file", safetyPath];
    const safety = spawnSync(dumpTool, dumpArgs, { env, stdio: "inherit" });
    if (safety.status !== 0) throw new Error("SAFETY_BACKUP_FAILED");
    writeEntry(path.join(dir, "manifest.jsonl"), {
      file: safetyName, createdAt: new Date().toISOString(), size: statSync(safetyPath).size,
      sha256: sha256(safetyPath), purpose: "pre-restore",
    });

    const started = Date.now();
    const restoreArgs = ["--clean", "--if-exists", "--no-owner", "--no-privileges", "--dbname", conn.database, "--format=custom", target];
    const result = spawnSync(restoreTool, restoreArgs, { env, stdio: "inherit" });
    const durationMs = Date.now() - started;
    writeEntry(path.join(dir, "restore-log.jsonl"), {
      file: name, restoredAt: new Date().toISOString(), ok: result.status === 0, durationMs,
    });
    if (result.status !== 0) throw new Error("RESTORE_FAILED");
    console.log(`تمت الاستعادة في ${durationMs}ms — سُجّل وقت الاستعادة محلياً بدل ادعاء RTO نظري`);
    return;
  }

  if (action !== "backup") throw new Error("BACKUP_ACTION_UNKNOWN");
  const tool = resolveTool("PG_DUMP_PATH", "pg_dump");
  if (dryRun) {
    console.log(JSON.stringify({ command: "backup", database: conn.database, dir, retentionDays, toolFound: Boolean(tool) }));
    return;
  }
  if (!tool) throw new Error("PG_DUMP_MISSING");
  mkdirSync(dir, { recursive: true });
  const name = backupFileName(new Date(), conn.database);
  const target = safeBackupPath(dir, name);
  const result = spawnSync(tool, ["--format=custom", "--no-owner", "--no-privileges", "--file", target], { env, stdio: "inherit" });
  if (result.status !== 0) throw new Error("BACKUP_FAILED");
  writeEntry(path.join(dir, "manifest.jsonl"), {
    file: name, createdAt: new Date().toISOString(), size: statSync(target).size, sha256: sha256(target),
  });
  console.log(`نسخة احتياطية: ${name}`);
}

try {
  run(process.argv[2] || "backup");
} catch (error) {
  console.error(`[backup] ${(error as Error).message}`);
  process.exit(1);
}
