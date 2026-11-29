import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { serializeSupplierInvoice, supplierInvoiceInclude, createSupplierInvoiceTx } from "@/lib/accounting/supplier-invoices";
import { resolveBranchReadScope } from "@/lib/branch-scope";
import { readIdempotencyKey, withIdempotency } from "@/lib/idempotency";
import { paginationMeta, parsePaging } from "@/lib/pagination";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { requestContext } from "@/lib/security/audit";
import { createSupplierInvoiceSchema } from "@/validators/document";

const statusSchema = z.enum(["POSTED", "CANCELLED"]);

/** GET /api/purchases/invoices — فواتير المورد؛ الرصيد مشتق ولا يُخزَّن */
export async function GET(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "purchase.view" });
    const { searchParams } = new URL(request.url);
    const paging = parsePaging(searchParams, 100, 500);
    const branchId = await resolveBranchReadScope(user, searchParams.get("branchId"));
    const rawSupplier = searchParams.get("supplierId");
    if (rawSupplier && !z.string().uuid().safeParse(rawSupplier).success) {
      return NextResponse.json({ error: "معرّف المورد غير صالح" }, { status: 422 });
    }
    const rawStatus = searchParams.get("status");
    const status = statusSchema.safeParse(rawStatus);
    const where = {
      tenantId: user.tenantId,
      ...(branchId ? { branchId } : {}),
      ...(rawSupplier ? { supplierId: rawSupplier } : {}),
      ...(rawStatus ? { status: status.success ? status.data : "POSTED" } : {}),
    };
    const [invoices, total] = await Promise.all([
      prisma.supplierInvoice.findMany({
        where,
        include: supplierInvoiceInclude,
        orderBy: { createdAt: "desc" },
        take: paging.take,
        skip: paging.skip,
      }),
      prisma.supplierInvoice.count({ where }),
    ]);
    return NextResponse.json({
      supplierInvoices: invoices.map(serializeSupplierInvoice),
      pagination: paginationMeta(total, paging),
    });
  } catch (error) {
    return apiError(error);
  }
}

/** POST /api/purchases/invoices — فاتورة من كميات مستلمة فعلية + قيد محاسبي */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "purchase.manage" });
    const parsed = createSupplierInvoiceSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      const message = parsed.error.issues.map((issue) => issue.message).filter((m, i, a) => a.indexOf(m) === i).join("، ");
      return NextResponse.json({ error: message || "بيانات الفاتورة غير صالحة", details: parsed.error.flatten() }, { status: 422 });
    }
    if (!user.branchId) return NextResponse.json({ error: "لا يوجد فرع نشط للمستخدم" }, { status: 422 });
    const body = parsed.data;
    const idemKey = readIdempotencyKey(body.idempotencyKey ?? request.headers.get("idempotency-key"));
    const audit = await requestContext();

    const { value, replayed } = await prisma.$transaction(async (tx) =>
      withIdempotency(tx, user.tenantId, idemKey, "supplierInvoice.create", async () =>
        createSupplierInvoiceTx(
          tx,
          {
            tenantId: user.tenantId,
            branchId: user.branchId!,
            createdById: user.id,
            purchaseOrderId: body.purchaseOrderId,
            invoiceDate: body.invoiceDate,
            dueDate: body.dueDate,
            supplierReference: body.supplierReference,
            notes: body.notes,
            vatRate: body.vatRate,
            lines: body.lines,
          },
          audit,
        ),
      ),
    );
    return NextResponse.json({ ...value, replayed }, { status: replayed ? 200 : 201 });
  } catch (error) {
    return apiError(error);
  }
}
