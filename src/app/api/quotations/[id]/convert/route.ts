import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { HttpError } from "@/lib/errors";
import { readIdempotencyKey, withIdempotency } from "@/lib/idempotency";
import { documentNumber } from "@/lib/sequence";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { riyadhDateKey } from "@/lib/utils";

type Params = { params: Promise<{ id: string }> };

type ConversionResult = { salesOrderId: string; number: string };

/** POST /api/quotations/[id]/convert — تحويل عرض السعر إلى أمر بيع */
export async function POST(request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "salesOrders.manage" });
    const { id } = await params;
    const idemKey = readIdempotencyKey(
      (await request.json().catch(() => ({})))?.idempotencyKey ?? request.headers.get("idempotency-key"),
    );

    const { value, replayed } = await prisma.$transaction(async (tx) => {
      // قفل على عرض السعر: طلبان متزامنان لا يجب أن ينشئا أمرَي بيع
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`quote:${id}`})::bigint)`;

      return withIdempotency(tx, user.tenantId, idemKey, "quotation.convert", async () => {
        const quote = await tx.quotation.findFirst({
          where: { id, tenantId: user.tenantId },
          include: { lines: { orderBy: { lineNumber: "asc" } } },
        });
        if (!quote) throw new HttpError(404, "عرض السعر غير موجود");
        if (["CANCELLED", "REJECTED", "EXPIRED", "CONVERTED"].includes(quote.status)) {
          throw new HttpError(409, "لا يمكن تحويل عرض سعر بهذه الحالة");
        }
        if (riyadhDateKey(quote.validUntil) < riyadhDateKey()) {
          throw new HttpError(409, "انتهت صلاحية عرض السعر");
        }

        const year = new Date().getFullYear();
        const number = await documentNumber(tx, user.tenantId, "salesOrder", year);
        const created = await tx.salesOrder.create({
          data: {
            tenantId: quote.tenantId,
            branchId: quote.branchId,
            customerId: quote.customerId,
            quotationId: quote.id,
            number,
            orderDate: new Date(),
            deliveryDate: null,
            status: "DRAFT",
            paymentMethod: "CASH",
            notes: quote.notes,
            currency: quote.currency,
            documentCurrency: quote.documentCurrency,
            fxRateToSar: quote.fxRateToSar,
            fxEffectiveDate: quote.fxEffectiveDate,
            fxSource: quote.fxSource,
            documentTotal: quote.documentTotal ?? quote.total,
            subtotal: quote.subtotal,
            discountAmount: quote.discountAmount,
            vatRate: quote.vatRate,
            vatAmount: quote.vatAmount,
            total: quote.total,
            lines: {
              create: quote.lines.map((line) => ({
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
        await tx.quotation.update({ where: { id: quote.id }, data: { status: "CONVERTED" } });
        return { salesOrderId: created.id, number: created.number } satisfies ConversionResult;
      });
    });

    return NextResponse.json({ ...value, replayed }, { status: replayed ? 200 : 201 });
  } catch (error) {
    return apiError(error);
  }
}
