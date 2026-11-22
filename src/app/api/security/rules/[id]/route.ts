import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireAuth, requirePlatformAdmin } from "@/lib/rbac";
import { logRequestEvent } from "@/lib/security/audit";

type Params = { params: Promise<{ id: string }> };

/** PATCH /api/security/rules/[id] — تفعيل/تعطيل قاعدة */
export async function PATCH(request: Request, { params }: Params) {
  try {
    const user = await requireAuth(["ADMIN"]);
    requirePlatformAdmin(user);
    const { id } = await params;
    const body = (await request.json()) as { enabled?: boolean };
    const rule = await prisma.firewallRule.update({
      where: { id, tenantId: user.tenantId },
      data: { enabled: Boolean(body.enabled) },
    });
    await logRequestEvent({
      type: "FIREWALL_RULE_TOGGLED",
      severity: "warning",
      detail: `${rule.kind} ${rule.value} → ${rule.enabled ? "مفعّلة" : "معطّلة"}`,
      source: "api",
      tenantId: user.tenantId,
    });
    return NextResponse.json(rule);
  } catch (error) {
    return apiError(error);
  }
}

/** DELETE /api/security/rules/[id] — حذف قاعدة */
export async function DELETE(_request: Request, { params }: Params) {
  try {
    const user = await requireAuth(["ADMIN"]);
    requirePlatformAdmin(user);
    const { id } = await params;
    const rule = await prisma.firewallRule.delete({ where: { id, tenantId: user.tenantId } });
    await logRequestEvent({
      type: "FIREWALL_RULE_REMOVED",
      severity: "warning",
      detail: `${rule.kind} ${rule.value}`,
      source: "api",
      tenantId: user.tenantId,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
