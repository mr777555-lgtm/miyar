import type { Prisma } from "@prisma/client";

/** سجل تدقيق منظّم (مَن/متى/ماذا/المصدر) يكمل أحداث SecurityEvent النصية. */
export type AuditEntry = {
  tenantId: string;
  userId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  changes?: Record<string, unknown> | null;
  ip?: string | null;
  userAgent?: string | null;
};

export type AuditRow = {
  id: string;
  createdAt: Date;
  tenantId: string;
  userId: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  changes: unknown;
  ipAddress: string | null;
  userAgent: string | null;
};

/** تعقيم القيم النصية داخل الكائنات قبل تسلسلها JSON، لا بداية الخلية فقط. */
function sanitizeNested(value: unknown): unknown {
  if (typeof value === "string") return /^[=+\-@]/.test(value) ? `'${value}` : value;
  if (Array.isArray(value)) return value.map(sanitizeNested);
  if (value && typeof value === "object") {
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>).map(([key, nested]) => [key, sanitizeNested(nested)]),
      );
    }
  }
  return value;
}

function cell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const raw = typeof value === "object" ? JSON.stringify(sanitizeNested(value)) : String(value);
  // سطر واحد لكل صف، بلا حقن صيغ في جداول CSV
  const text = raw.replace(/[\r\n\t]+/g, " ").replace(/"/g, '""').slice(0, 4000);
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe}"`;
}

export async function logTxAudit(tx: Prisma.TransactionClient, entry: AuditEntry): Promise<void> {
  await tx.auditLog.create({
    data: {
      tenantId: entry.tenantId,
      userId: entry.userId ?? null,
      action: entry.action.slice(0, 64),
      entity: entry.entity.slice(0, 64),
      entityId: entry.entityId?.slice(0, 128) ?? null,
      changes: entry.changes ? (entry.changes as Prisma.InputJsonValue) : undefined,
      ipAddress: entry.ip?.slice(0, 64) ?? null,
      userAgent: entry.userAgent?.slice(0, 300) ?? null,
    },
  });
}

/** CSV بـBOM وأرقام لاتينية؛ يُصدَّر من المسار المصرَّح له فقط. */
export function auditCsv(rows: AuditRow[]): string {
  const header = "التاريخ (UTC),الإجراء,الكيان,معرّف الكيان,المستخدم,عنوان IP,التغييرات";
  const lines = rows.map((row) =>
    [
      cell(row.createdAt.toISOString()),
      cell(row.action),
      cell(row.entity),
      cell(row.entityId),
      cell(row.userId),
      cell(row.ipAddress),
      cell(row.changes),
    ].join(","),
  );
  return `\uFEFF${[header, ...lines].join("\r\n")}\r\n`;
}
