import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { parseRange } from "@/lib/analytics";
import { paginationMeta } from "@/lib/pagination";
import { requireAuth, requirePlatformAdmin } from "@/lib/rbac";
import { auditCsv, type AuditRow } from "@/lib/security/audit-log";
import { logRequestEvent } from "@/lib/security/audit";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

const MAX_ROWS = 5000;

/** تصدير سجل التدقيق — المتحكم فقط، نافذة زمنية محدودة، بلا أسرار ولا قيود مفتوحة. */
export async function GET(request: Request) {
  try {
    const user = await requireAuth(["ADMIN"], { allowInactive: true });
    requirePlatformAdmin(user);
    const params = new URL(request.url).searchParams;
    const range = parseRange(params.get("from"), params.get("to"), 6 * 365 + 2);
    if (!range) {
      return NextResponse.json({ error: "نافذة التاريخ غير صالحة (YYYY-MM-DD، من ≤ إلى، حتى 6 سنوات)" }, { status: 422 });
    }
    const action = (params.get("type") ?? "").trim().slice(0, 64);
    const entity = (params.get("entity") ?? "").trim().slice(0, 64);
    const time = {
      createdAt: { gte: range.from, lte: new Date(range.to.getTime() + 86_400_000 - 1) },
    };
    const structuredWhere = {
      ...time,
      tenantId: user.tenantId,
      ...(action ? { action } : {}),
      ...(entity ? { entity } : {}),
    };
    const eventsWhere = {
      ...time,
      OR: [{ tenantId: user.tenantId }, { tenantId: null }],
      ...(action ? { type: action } : {}),
      ...(entity ? { source: entity } : {}),
    };

    const [structured, events, structuredTotal, eventsTotal] = await Promise.all([
      prisma.auditLog.findMany({
        where: structuredWhere,
        orderBy: { createdAt: "desc" },
        take: MAX_ROWS,
        select: {
          id: true, createdAt: true, tenantId: true, userId: true, action: true, entity: true,
          entityId: true, changes: true, ipAddress: true, userAgent: true,
        },
      }),
      prisma.securityEvent.findMany({
        where: eventsWhere,
        orderBy: { createdAt: "desc" },
        take: MAX_ROWS,
        select: {
          id: true, createdAt: true, tenantId: true, type: true, detail: true,
          ip: true, userAgent: true, source: true, path: true, method: true,
        },
      }),
      prisma.auditLog.count({ where: structuredWhere }),
      prisma.securityEvent.count({ where: eventsWhere }),
    ]);

    const rows: AuditRow[] = [
      ...structured.map((row) => ({ ...row, changes: row.changes })),
      ...events.map((event) => ({
        id: event.id,
        createdAt: event.createdAt,
        tenantId: event.tenantId ?? user.tenantId,
        userId: null,
        action: event.type,
        entity: event.source,
        entityId: [event.method, event.path].filter(Boolean).join(" ") || null,
        changes: event.detail,
        ipAddress: event.ip,
        userAgent: event.userAgent,
      })),
    ]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, MAX_ROWS);

    await logRequestEvent({
      type: "AUDIT_EXPORTED",
      severity: "warning",
      tenantId: user.tenantId,
      detail: `تصدير ${rows.length} حدثاً من ${range.from.toISOString().slice(0, 10)} إلى ${range.to.toISOString().slice(0, 10)}`,
      source: "api",
    }, { required: true });

    const csv = auditCsv(rows);
    return new NextResponse(csv, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="miyar-audit-${range.from.toISOString().slice(0, 10)}-${range.to.toISOString().slice(0, 10)}.csv"`,
        "cache-control": "private, no-store",
        "x-total-rows": String(structuredTotal + eventsTotal),
        "x-page-size": String(paginationMeta(rows.length, { page: 1, take: MAX_ROWS, skip: 0 }).pageSize),
      },
    });
  } catch (error) {
    return apiError(error);
  }
}
