import path from "node:path";

/** ZATCA VAT Records Guideline v3: 6 سنوات افتراضياً (قابلة للضبط محلياً). */
export const DEFAULT_RETENTION_DAYS = 6 * 365;

export type DbConnection = {
  host: string;
  port: string;
  user: string;
  password: string;
  database: string;
};

/** يقرأ رابط PostgreSQL دون إرسال كلمة المرور إلى سطر الأوامر أو السجلات. */
export function parseDatabaseUrl(raw: string): DbConnection {
  if (!raw) throw new Error("BACKUP_DATABASE_URL_MISSING");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("BACKUP_DATABASE_URL_INVALID");
  }
  if (!/^postgres(?:ql)?:$/.test(url.protocol)) throw new Error("BACKUP_DATABASE_URL_INVALID");
  const host = decodeURIComponent(url.hostname);
  const user = decodeURIComponent(url.username);
  const database = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
  if (!host || !user || !database) throw new Error("BACKUP_DATABASE_URL_INCOMPLETE");
  return {
    host,
    port: url.port || "5432",
    user,
    password: decodeURIComponent(url.password),
    database,
  };
}

/** متغيرات بيئة أدوات PostgreSQL — لا تُطبع أبداً. */
export function toolEnv(conn: DbConnection): Record<string, string> {
  return {
    PGHOST: conn.host,
    PGPORT: conn.port,
    PGUSER: conn.user,
    PGPASSWORD: conn.password,
    PGDATABASE: conn.database,
  };
}

export function backupFileName(now: Date, database = "zatca_pos"): string {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const safeDb = database.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64) || "db";
  return `${safeDb}_${stamp}.dump`;
}

const NAME_RE = /^([A-Za-z0-9_-]{1,64})_(\d{8}T\d{6}Z)\.dump$/;

export function isBackupFileName(name: string): boolean {
  return NAME_RE.test(name) && fileTimestamp(name) !== null;
}

/** يمنع مسارات مثل `../x.dump` أو أسماء مزيفة قبل أي حذف أو استعادة. */
export function fileTimestamp(name: string): Date | null {
  const match = NAME_RE.exec(name);
  if (!match) return null;
  const stamp = match[2];
  const iso = `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}T${stamp.slice(9, 11)}:${stamp.slice(11, 13)}:${stamp.slice(13, 15)}Z`;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime()) || date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z") !== stamp) {
    return null;
  }
  return date;
}

export function expiredBackups(names: string[], now: Date, retentionDays = DEFAULT_RETENTION_DAYS): string[] {
  const cutoff = now.getTime() - retentionDays * 86_400_000;
  return names
    .filter((name) => {
      const timestamp = fileTimestamp(name);
      return timestamp !== null && timestamp.getTime() < cutoff;
    })
    .sort();
}

/** المسار النهائي داخل مجلد النسخ فقط — أي محاولة خروج تُرفض. */
export function safeBackupPath(dir: string, name: string): string {
  if (!isBackupFileName(name)) throw new Error("BACKUP_NAME_INVALID");
  const root = path.resolve(dir);
  const full = path.resolve(root, name);
  if (path.dirname(full) !== root) throw new Error("BACKUP_PATH_ESCAPE");
  return full;
}
