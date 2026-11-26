import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { calculateDocument } from "@/lib/documents";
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
    const parsed = createQuotationSchema.safeParse(await request.json());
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
    const year = new Date(body.issueDate).getFullYear();
    if (!user.branchId) return NextResponse.json({ error: "لا يوجد فرع نشط للمستخدم" }, { status: 422 });
    const branchId = user.branchId;

    const quotation = await prisma.$transaction(async (tx) => {
      const number = await documentNumber(tx, user.tenantId, "quotation", year);
      return tx.quotation.create({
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
        currency: tenant.currency,
        subtotal: calc.subtotal,
        discountAmount: calc.discountAmount,
        vatRate,
        vatAmount: calc.vatAmount,
        total: calc.total,
        lines: {
          create: calc.lines.map(({ ...line }) => ({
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
    });

    return NextResponse.json({ quotationId: quotation.id, number: quotation.number }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
