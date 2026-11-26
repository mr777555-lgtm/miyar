import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { contractUpdateSchema } from "@/lib/hr/schemas";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { logRequestEvent } from "@/lib/security/audit";

type Params = { params: Promise<{ id: string }> };

/** PATCH /api/hr/contracts/:id — إنهاء أو انتهاء العقد دون حذفه */
export async function PATCH(request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "hr.manage" });
    const { id } = await params;
    const parsed = contractUpdateSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: "حالة العقد غير صالحة" }, { status: 422 });
    const existing = await prisma.employmentContract.findFirst({
      where: { id, tenantId: user.tenantId },
      select: { id: true },
    });
    if (!existing) return NextResponse.json({ error: "العقد غير موجود" }, { status: 404 });
    const contract = await prisma.employmentContract.update({
      where: { id, tenantId: user.tenantId },
      data: { status: parsed.data.status },
    });
    await logRequestEvent({
      type: "HR_CONTRACT_STATUS_CHANGED",
      severity: "warning",
      detail: `تغيير حالة العقد ${id} إلى ${parsed.data.status}`,
      source: "api",
      tenantId: user.tenantId,
    });
    return NextResponse.json({ contract });
  } catch (error) {
    return apiError(error);
  }
}
