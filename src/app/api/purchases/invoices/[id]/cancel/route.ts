import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { cancelSupplierInvoiceTx } from "@/lib/accounting/supplier-invoices";
import { resolveBranchReadScope } from "@/lib/branch-scope";
import { readIdempotencyKey, withIdempotency } from "@/lib/idempotency";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { requestContext } from "@/lib/security/audit";
import { cancelSupplierInvoiceSchema } from "@/validators/document";

type Params = { params: Promise<{ id: string }> };

/** POST /api/purchases/invoices/:id/cancel — إلغاء بقيد عكسي لا بحذف */
export async function POST(request: Request, { params }: Params) {
  try {
    const user = await requireAuth(["ADMIN", "ACCOUNTANT"], { capability: "accounting.manage" });
    const { id } = await params;
    const parsed = cancelSupplierInvoiceSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: "سبب الإلغاء طويل جداً" }, { status: 422 });
    const body = parsed.data;
    const invoice = await prisma.supplierInvoice.findFirst({
      where: { id, tenantId: user.tenantId },
      select: { id: true, branchId: true },
    });
    if (!invoice) return NextResponse.json({ error: "فاتورة المورد غير موجودة" }, { status: 404 });
    await resolveBranchReadScope(user, invoice.branchId);
    const audit = await requestContext();
    const idemKey = readIdempotencyKey(body.idempotencyKey ?? request.headers.get("idempotency-key"));

    const { value, replayed } = await prisma.$transaction(async (tx) =>
      withIdempotency(tx, user.tenantId, idemKey, "supplierInvoice.cancel", async () =>
        cancelSupplierInvoiceTx(tx, user.tenantId, id, body.reason ?? null, audit),
      ),
    );
    return NextResponse.json({ ...value, replayed }, { status: replayed ? 200 : 201 });
  } catch (error) {
    return apiError(error);
  }
}
