import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { issueInvoice, type IssueInvoiceResult } from "@/lib/zatca";
import { createInvoiceSchema } from "@/validators/invoice";

/** GET /api/invoices — قائمة فواتير المؤسسة */
export async function GET() {
  try {
    const user = await requireAuth(undefined, { capability: "invoices.view" });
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

/** POST /api/invoices — إنشاء فاتورة ZATCA كاملة داخل معاملة ذرية واحدة */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "invoices.create" });
    const body = await request.json();
    const parsed = createInvoiceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "بيانات غير صالحة", details: parsed.error.flatten() },
        { status: 422 }
      );
    }
    const branchId = user.branchId;
    if (!branchId) throw new Error("المستخدم غير مرتبط بفرع");

    const idempotencyKey = parsed.data.idempotencyKey;
    const result = await prisma.$transaction(async (tx) => {
      if (idempotencyKey) {
        const existing = await tx.idempotencyKey.findUnique({
          where: { tenantId_key: { tenantId: user.tenantId, key: idempotencyKey } },
          select: { result: true },
        });
        if (existing) return existing.result as unknown as IssueInvoiceResult;
        // الحجز داخل نفس المعاملة يمنع إنشاء فاتورتين عند إعادة الإرسال المتزامنة
        await tx.idempotencyKey.create({
          data: { tenantId: user.tenantId, key: idempotencyKey, result: {} },
        });
      }

      const issued = await issueInvoice({
        tenantId: user.tenantId,
        branchId,
        cashierId: user.id,
        ...parsed.data,
      }, tx);

      if (idempotencyKey) {
        await tx.idempotencyKey.update({
          where: { tenantId_key: { tenantId: user.tenantId, key: idempotencyKey } },
          data: { result: issued as unknown as Prisma.InputJsonValue },
        });
      }
      return issued;
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
