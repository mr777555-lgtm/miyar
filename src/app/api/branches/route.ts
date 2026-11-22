import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

export async function GET() {
  try {
    const user = await requireAuth(undefined, { allowInactive: true, capability: "settings.manage" });
    const branches = await prisma.branch.findMany({
      where: { tenantId: user.tenantId },
      select: { id: true, name: true, code: true, deviceName: true },
      orderBy: { code: "asc" },
    });
    return NextResponse.json({ branches });
  } catch (error) {
    return apiError(error);
  }
}
