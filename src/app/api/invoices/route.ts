import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { requireAuth } from "@/lib/rbac";
import { issueInvoice } from "@/lib/zatca";
import { createInvoiceSchema } from "@/validators/invoice";
import { prisma } from "@/lib/prisma";

/** GET /api/invoices — قائمة فواتير المؤسسة */
export async function GET() {
  try {
    const user = await requireAuth();
    const invoices = await prisma.invoice.findMany({
      where: { tenantId: user.tenantId },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true, invoiceNumber: true, icv: true, type: true, status: true,
        totalIncludingVat: true, vatAmount: true, issueDate: true, createdAt: true,
        customer: { select: { name: true } },
      },
    });
    return NextResponse.json({ invoices });
  } catch (error) {
    return apiError(error);
  }
}

/** POST /api/invoices — إنشاء فاتورة ZATCA كاملة */
export async function POST(request: Request) {
  try {
    const user = await requireAuth();
    const body = await request.json();
    const parsed = createInvoiceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "بيانات غير صالحة", details: parsed.error.flatten() },
        { status: 422 }
      );
    }

    if (!user.branchId) throw new Error("المستخدم غير مرتبط بفرع");

    // إعادة إرسال آمنة: نفس المفتاح يُرجع نفس النتيجة ولا ينشئ فاتورة ثانية
    const idempotencyKey = parsed.data.idempotencyKey;
    if (idempotencyKey) {
      const existing = await prisma.idempotencyKey.findUnique({
        where: { tenantId_key: { tenantId: user.tenantId, key: idempotencyKey } },
        select: { result: true },
      });
      if (existing) return NextResponse.json(existing.result, { status: 201 });
    }

    const result = await issueInvoice({
      tenantId: user.tenantId,
      branchId: user.branchId,
      cashierId: user.id,
      ...parsed.data,
    });

    if (idempotencyKey) {
      await prisma.idempotencyKey.createMany({
        data: [{
          tenantId: user.tenantId,
          key: idempotencyKey,
          result: result as unknown as Prisma.InputJsonValue,
        }],
        skipDuplicates: true,
      });
    }

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
