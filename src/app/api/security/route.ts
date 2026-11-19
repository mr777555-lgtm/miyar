import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { FIREWALL } from "@/lib/security/edge";

/** GET /api/security — نظرة عامة على جدار الحماية (للمدير فقط) */
export async function GET() {
  try {
    await requireAuth(["ADMIN"]);
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [events, allCount, dayCount, rules] = await Promise.all([
      prisma.securityEvent.findMany({ orderBy: { createdAt: "desc" }, take: 80 }),
      prisma.securityEvent.count(),
      prisma.securityEvent.count({ where: { createdAt: { gte: since } } }),
      prisma.firewallRule.findMany({ orderBy: { createdAt: "desc" } }),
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
