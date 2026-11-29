import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { createVoucherTx } from "@/lib/accounting/vouchers";
import { resolveBranchReadScope } from "@/lib/branch-scope";
import { readIdempotencyKey, withIdempotency } from "@/lib/idempotency";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { requestContext } from "@/lib/security/audit";
import { assertOwned } from "@/lib/tenant";
import { paySupplierInvoiceSchema } from "@/validators/document";

type Params = { params: Promise<{ id: string }> };

/** POST /api/purchases/invoices/:id/pay — سند صرف واحد لفاتورة واحدة، بقيد متوازن */
export async function POST(request: Request, { params }: Params) {
  try {
    const user = await requireAuth(["ADMIN", "ACCOUNTANT"], { capability: "accounting.manage" });
    const { id } = await params;
    const parsed = paySupplierInvoiceSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      const message = parsed.error.issues.map((issue) => issue.message).filter((m, i, a) => a.indexOf(m) === i).join("، ");
      return NextResponse.json({ error: message || "بيانات الدفع غير صالحة" }, { status: 422 });
    }
    const body = parsed.data;
    const invoice = await prisma.supplierInvoice.findFirst({
      where: { id, tenantId: user.tenantId },
      select: {
        id: true, branchId: true, supplierId: true, status: true,
        supplier: { select: { name: true, nameAr: true } },
      },
    });
    if (!invoice) return NextResponse.json({ error: "فاتورة المورد غير موجودة" }, { status: 404 });
    await resolveBranchReadScope(user, invoice.branchId);
    await assertOwned(user.tenantId, { account: [body.accountId], supplier: [invoice.supplierId] });

    const payable = await prisma.account.findFirst({
      where: { tenantId: user.tenantId, code: "2100", isActive: true },
      select: { id: true },
    });
    if (!payable) throw new Error("CHART_OF_ACCOUNTS_INCOMPLETE");
    const audit = await requestContext();
    const idemKey = readIdempotencyKey(body.idempotencyKey ?? request.headers.get("idempotency-key"));

    const { value, replayed } = await prisma.$transaction(async (tx) =>
      withIdempotency(tx, user.tenantId, idemKey, "supplierInvoice.pay", async () =>
        createVoucherTx(
          tx,
          {
            tenantId: user.tenantId,
            type: "PAYMENT",
            accountKind: body.accountKind,
            branchId: invoice.branchId,
            date: body.date,
            accountId: body.accountId,
            counterAccountId: payable.id,
            supplierId: invoice.supplierId,
            supplierInvoiceId: invoice.id,
            partyName: invoice.supplier.nameAr || invoice.supplier.name,
            amount: body.amount,
            method: body.method,
            reference: body.reference,
            description: body.description,
            createdById: user.id,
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
