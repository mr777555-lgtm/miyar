import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireAuth, requirePlatformAdmin } from "@/lib/rbac";
import { logRequestEvent } from "@/lib/security/audit";

const schema = z.object({
  kind: z.enum(["IP_BLOCK", "IP_ALLOW"]),
  value: z
    .string()
    .trim()
    .min(3)
    .max(64)
    .regex(/^([0-9a-fA-F:.]+)(\/\d{1,2})?$/, "صيغة العنوان غير صالحة"),
  reason: z.string().trim().max(200).optional(),
});

/** POST /api/security/rules — إضافة قاعدة IP (للمدير فقط) */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(["ADMIN"]);
    requirePlatformAdmin(user);
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "بيانات غير صالحة" },
        { status: 422 },
      );
    }
    const rule = await prisma.firewallRule.create({
      data: {
        ...parsed.data,
        reason: parsed.data.reason || null,
        createdBy: user.id,
        tenantId: user.tenantId,
      },
    });
    await logRequestEvent({
      type: "FIREWALL_RULE_ADDED",
      severity: "warning",
      detail: `${parsed.data.kind} ${parsed.data.value}`,
      source: "api",
      tenantId: user.tenantId,
    });
    return NextResponse.json(rule, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
