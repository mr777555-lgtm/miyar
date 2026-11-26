import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { requireEmployee } from "@/lib/hr/access";
import { contractSchema } from "@/lib/hr/schemas";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { logRequestEvent } from "@/lib/security/audit";

const toDay = (value: string) => new Date(`${value}T00:00:00.000Z`);

/** GET /api/hr/contracts — عقود موظفي الشركة */
export async function GET() {
  try {
    const user = await requireAuth(undefined, { capability: "hr.view" });
    const contracts = await prisma.employmentContract.findMany({
      where: { tenantId: user.tenantId },
      include: { employee: { select: { id: true, nameAr: true, employeeNumber: true } } },
      orderBy: { startDate: "desc" },
      take: 300,
    });
    return NextResponse.json({ contracts });
  } catch (error) {
    return apiError(error);
  }
}

/** POST /api/hr/contracts — عقد جديد لموظف تابع للشركة */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "hr.manage" });
    const parsed = contractSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: "بيانات العقد غير صالحة", details: parsed.error.flatten() }, { status: 422 });
    }
    const data = parsed.data;
    await requireEmployee(user.tenantId, data.employeeId);
    const contract = await prisma.employmentContract.create({
      data: {
        tenantId: user.tenantId,
        employeeId: data.employeeId,
        contractType: data.contractType,
        position: data.position,
        startDate: toDay(data.startDate),
        endDate: data.endDate ? toDay(data.endDate) : null,
        salaryCents: data.salaryCents,
        notes: data.notes || null,
      },
    });
    await logRequestEvent({
      type: "HR_CONTRACT_CREATED",
      severity: "info",
      detail: `عقد جديد للموظف ${data.employeeId}`,
      source: "api",
      tenantId: user.tenantId,
    });
    return NextResponse.json({ contract }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
