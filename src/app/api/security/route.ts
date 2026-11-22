import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireAuth, requirePlatformAdmin } from "@/lib/rbac";
import { FIREWALL } from "@/lib/security/edge";

/** GET /api/security — نظرة عامة على جدار الحماية (للمدير فقط) */
export async function GET() {
  try {
    const user = await requireAuth(["ADMIN"]);
    requirePlatformAdmin(user);
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    // الأحداث العامة (tenantId=null) تُعرض للجميع؛ أحداث المؤسسات الأخرى مخفية.
    const scope = { OR: [{ tenantId: user.tenantId }, { tenantId: null }] };
    const [events, allCount, dayCount, rules] = await Promise.all([
      prisma.securityEvent.findMany({ where: scope, orderBy: { createdAt: "desc" }, take: 80 }),
      prisma.securityEvent.count({ where: scope }),
      prisma.securityEvent.count({
        where: { OR: [{ tenantId: user.tenantId }, { tenantId: null }], createdAt: { gte: since } },
      }),
      prisma.firewallRule.findMany({
        where: { OR: [{ tenantId: user.tenantId }, { tenantId: null }] },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    const byType: Record<string, number> = {};
    for (const e of events) byType[e.type] = (byType[e.type] ?? 0) + 1;

    return NextResponse.json({
      config: {
        enabled: FIREWALL.enabled,
        csrf: FIREWALL.csrf,
        headers: FIREWALL.headers,
        allowIps: FIREWALL.allowIps,
        denyIps: FIREWALL.denyIps,
        loginLimit: FIREWALL.loginLimit,
        apiLimit: FIREWALL.apiLimit,
      },
      summary: {
        totalEvents: allCount,
        events24h: dayCount,
        blocked24h: events.filter(
          (e) => e.createdAt >= since && ["IP_BLOCKED", "CSRF_BLOCK", "RATE_LIMIT"].includes(e.type),
        ).length,
        activeRules: rules.filter((r) => r.enabled).length,
        types: byType,
      },
      rules,
      events,
    });
  } catch (error) {
    return apiError(error);
  }
}
