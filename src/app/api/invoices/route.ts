import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { readIdempotencyKey, withIdempotency } from "@/lib/idempotency";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { issueInvoice } from "@/lib/zatca";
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

    const idempotencyKey = readIdempotencyKey(parsed.data.idempotencyKey);
    const { value: result, replayed } = await prisma.$transaction(async (tx) =>
      withIdempotency(tx, user.tenantId, idempotencyKey, "invoice.create", async () =>
        issueInvoice({
          tenantId: user.tenantId,
          branchId,
          cashierId: user.id,
          ...parsed.data,
          respectReservation: true, // البيع المباشر لا يستهلك كمية محجوزة لأمر آخر
        }, tx),
      ),
    );

    return NextResponse.json({ ...result, replayed }, { status: replayed ? 200 : 201 });
  } catch (error) {
    return apiError(error);
  }
}
