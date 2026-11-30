import type { QuotationStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { documentStatusSchema } from "@/validators/document";

type Params = { params: Promise<{ id: string }> };

/** GET /api/quotations/[id] */
export async function GET(_request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "quotations.view" });
    const { id } = await params;
    const quotation = await prisma.quotation.findFirst({
      where: { id, tenantId: user.tenantId },
      include: {
        customer: true,
        tenant: {
          select: {
            name: true, nameAr: true, vatNumber: true, crNumber: true, address: true,
            phone: true, email: true, city: true, region: true,
          },
        },
        lines: { orderBy: { lineNumber: "asc" } },
      },
    });
    if (!quotation) return NextResponse.json({ error: "غير موجود" }, { status: 404 });
    return NextResponse.json({ quotation });
  } catch (error) {
    return apiError(error);
  }
}

/** PATCH /api/quotations/[id] — تغيير الحالة */
export async function PATCH(request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "quotations.manage" });
    const { id } = await params;
    const parsed = documentStatusSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "حالة غير صالحة" }, { status: 422 });

    const allowed = ["DRAFT", "SENT", "ACCEPTED", "REJECTED", "EXPIRED", "CONVERTED", "CANCELLED"];
    if (!allowed.includes(parsed.data.status)) {
      return NextResponse.json({ error: "حالة غير مسموحة لعرض السعر" }, { status: 422 });
    }

    const quotation = await prisma.quotation.updateMany({
      where: { id, tenantId: user.tenantId },
      data: { status: parsed.data.status as QuotationStatus },
    });
    if (!quotation.count) return NextResponse.json({ error: "غير موجود" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}

/** DELETE /api/quotations/[id] — المسودات فقط */
export async function DELETE(_request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "quotations.manage" });
    const { id } = await params;
    const result = await prisma.quotation.deleteMany({
      where: { id, tenantId: user.tenantId, status: "DRAFT" },
    });
    if (!result.count) return NextResponse.json({ error: "يمكن حذف المسودات فقط" }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
