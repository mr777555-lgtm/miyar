import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

/** سياق اختيارات كشف الصندوق: الفروع والمستخدمون ضمن الشركة النشطة فقط */
export async function GET() {
  try {
    const user = await requireAuth(undefined, { capability: "accounting.view" });
    const [company, branches, users] = await Promise.all([
      prisma.tenant.findUnique({
        where: { id: user.tenantId },
        select: {
          id: true,
          name: true,
          nameAr: true,
          vatNumber: true,
          crNumber: true,
          address: true,
          city: true,
          region: true,
        },
      }),
      prisma.branch.findMany({
        where: { tenantId: user.tenantId },
        select: { id: true, name: true, nameAr: true, code: true },
        orderBy: { code: "asc" },
      }),
      prisma.user.findMany({
        where: { tenantId: user.tenantId },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          branchId: true,
          isActive: true,
        },
        orderBy: [{ isActive: "desc" }, { name: "asc" }],
      }),
    ]);

    return NextResponse.json({
      company,
      branches,
      users,
      current: { userId: user.id, branchId: user.branchId ?? null },
    });
  } catch (error) {
    return apiError(error);
  }
}
