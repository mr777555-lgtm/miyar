import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { resolveBranchReadScope } from "@/lib/branch-scope";
import { resolveDocumentCurrency } from "@/lib/exchange-rates";
import { readIdempotencyKey, withIdempotency } from "@/lib/idempotency";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { riyadhDateKey } from "@/lib/utils";
import { issueInvoice } from "@/lib/zatca";
import { createInvoiceSchema } from "@/validators/invoice";

/** GET /api/invoices — قائمة فواتير الفرع المسموح، أو كل الفروع لمن يملك branches.viewAll */
export async function GET(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "invoices.view" });
    const rawBranchId = new URL(request.url).searchParams.get("branchId");
    if (rawBranchId && !z.string().uuid().safeParse(rawBranchId).success) {
      return NextResponse.json({ error: "معرّف الفرع غير صالح" }, { status: 422 });
    }
    const branchId = await resolveBranchReadScope(user, rawBranchId);
    const invoices = await prisma.invoice.findMany({
      where: { tenantId: user.tenantId, ...(branchId ? { branchId } : {}) },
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

    const { currency, rateDate, ...invoiceBody } = parsed.data;
    const idempotencyKey = readIdempotencyKey(invoiceBody.idempotencyKey);
    const { value: result, replayed } = await prisma.$transaction(async (tx) =>
      withIdempotency(tx, user.tenantId, idempotencyKey, "invoice.create", async () => {
        const fx = await resolveDocumentCurrency(tx, user.tenantId, currency, rateDate ?? riyadhDateKey());
        return issueInvoice({
          tenantId: user.tenantId,
          branchId,
          cashierId: user.id,
          ...invoiceBody,
          respectReservation: true, // البيع المباشر لا يستهلك كمية محجوزة لأمر آخر
          fx:
            fx.isForeign && fx.effectiveDate && fx.source
              ? {
                  currency: fx.currency,
                  rateToSar: fx.rateToSar,
                  effectiveDate: fx.effectiveDate,
                  source: fx.source,
                }
              : undefined,
        }, tx);
      }),
    );

    return NextResponse.json({ ...result, replayed }, { status: replayed ? 200 : 201 });
  } catch (error) {
    return apiError(error);
  }
}
