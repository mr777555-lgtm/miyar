import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { leaveStatusSchema } from "@/lib/hr/schemas";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { logRequestEvent } from "@/lib/security/audit";

type Params = { params: Promise<{ id: string }> };

/** PATCH /api/hr/leaves/:id — اعتماد أو رفض؛ الإجازة المعتمدة فقط تُحتسب في المسير */
export async function PATCH(request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "hr.manage" });
    const { id } = await params;
    const parsed = leaveStatusSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: "قرار الإجازة غير صالح" }, { status: 422 });
    const existing = await prisma.leaveRequest.findFirst({
      where: { id, tenantId: user.tenantId },
      select: { id: true },
    });
    if (!existing) return NextResponse.json({ error: "طلب الإجازة غير موجود" }, { status: 404 });
    const leave = await prisma.leaveRequest.update({
      where: { id, tenantId: user.tenantId },
      data: { status: parsed.data.status },
    });
    await logRequestEvent({
      type: "HR_LEAVE_DECIDED",
      severity: "warning",
      detail: `اعتماد الإجازة ${id}: ${parsed.data.status}`,
      source: "api",
      tenantId: user.tenantId,
    });
    return NextResponse.json({ leave });
  } catch (error) {
    return apiError(error);
  }
}
