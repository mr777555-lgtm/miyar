import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { hasCapability } from "@/lib/capabilities";
import { prisma } from "@/lib/prisma";
import { storedFingerprintValid } from "@/lib/pos/session-service";
import { requireAuth } from "@/lib/rbac";

type Params = { params: Promise<{ id: string }> };

/** قراءة إقرار جلسة مختومة مع إعادة التحقق من بصمتها */
export async function GET(_request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { allowInactive: true });
    const { id } = await params;
    const session = await prisma.posSession.findFirst({
      where: { id, tenantId: user.tenantId },
    });
    if (!session) throw new Error("POS_SESSION_NOT_FOUND");

    const mayReadAll =
      user.isPlatformAdmin ||
      (await hasCapability(user.tenantId, user.role, "accounting.view", user.branchId));
    if (session.userId !== user.id && !mayReadAll) throw new Error("POS_SESSION_FORBIDDEN");

    return NextResponse.json({ session, fingerprintValid: storedFingerprintValid(session) });
  } catch (error) {
    return apiError(error);
  }
}
