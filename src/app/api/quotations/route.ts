import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { calculateDocument } from "@/lib/documents";
import { fxDocumentFields, resolveDocumentCurrency } from "@/lib/exchange-rates";
import { readIdempotencyKey, withIdempotency } from "@/lib/idempotency";
import { documentNumber } from "@/lib/sequence";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { assertOwned } from "@/lib/tenant";
import { createQuotationSchema } from "@/validators/document";

/** GET /api/quotations — عروض الأسعار */
export async function GET() {
  try {
    const user = await requireAuth(undefined, { capability: "quotations.view" });
    const quotations = await prisma.quotation.findMany({
      where: { tenantId: user.tenantId },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { customer: { select: { name: true, nameAr: true } }, _count: { select: { lines: true } } },
    });
    return NextResponse.json({ quotations });
  } catch (error) {
    return apiError(error);
  }
}

/** POST /api/quotations — إنشاء عرض سعر */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "quotations.manage" });
    const raw = await request.json().catch(() => ({}));
    const idemKey = readIdempotencyKey(
      (raw as Record<string, unknown>)?.idempotencyKey ?? request.headers.get("idempotency-key"),
    );
    const parsed = createQuotationSchema.safeParse(raw);
    if (!parsed.success) {
      const message = parsed.error.issues.map((i) => i.message).filter((m, i, a) => a.indexOf(m) === i).join("، ");
      return NextResponse.json({ error: message || "بيانات غير صالحة", details: parsed.error.flatten() }, { status: 422 });
    }
    const body = parsed.data;
    await assertOwned(user.tenantId, {
      customer: [body.customerId],
      product: body.lines.map((l) => l.productId),
    });
    const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId } });
    const vatRate = body.vatRate ?? Number(tenant.vatRate);
    const calc = calculateDocument(body.lines, vatRate);
    const year = Number(body.issueDate.slice(0, 4));
    if (!user.branchId) return NextResponse.json({ error: "لا يوجد فرع نشط للمستخدم" }, { status: 422 });
    const branchId = user.branchId;

    const { value, replayed } = await prisma.$transaction(async (tx) =>
      withIdempotency(tx, user.tenantId, idemKey, "quotation.create", async () => {
        const number = await documentNumber(tx, user.tenantId, "quotation", year);
        const fx = await resolveDocumentCurrency(tx, user.tenantId, body.currency, body.rateDate ?? body.issueDate);
        const quotation = await tx.quotation.create({
          data: {
            tenantId: user.tenantId,
            branchId,
            customerId: body.customerId,
            number,
            issueDate: new Date(body.issueDate),
            validUntil: new Date(body.validUntil),
            reference: body.reference ?? null,
            notes: body.notes ?? null,
            terms: body.terms ?? null,
            currency: "SAR",
            ...fxDocumentFields(fx, calc.total),
            subtotal: calc.subtotal,
            discountAmount: calc.discountAmount,
            vatRate,
            vatAmount: calc.vatAmount,
            total: calc.total,
            lines: {
              create: calc.lines.map((line) => ({
                productId: line.productId,
                lineNumber: line.lineNumber,
                itemName: line.itemName,
                itemCode: line.itemCode,
                description: line.description,
                quantity: line.quantity,
                unitPrice: line.unitPrice,
                discountAmount: line.discountAmount,
                taxRate: line.taxRate,
                taxAmount: line.taxAmount,
                lineTotal: line.lineTotal,
              })),
            },
          },
        });
        return { quotationId: quotation.id, number: quotation.number };
      }),
    );

    return NextResponse.json({ ...value, replayed }, { status: replayed ? 200 : 201 });
  } catch (error) {
    return apiError(error);
  }
}
