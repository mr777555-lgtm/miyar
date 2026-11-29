import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { serializeSupplierInvoice, supplierInvoiceInclude } from "@/lib/accounting/supplier-invoices";
import { resolveBranchReadScope } from "@/lib/branch-scope";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

type Params = { params: Promise<{ id: string }> };

/** GET /api/purchases/invoices/:id */
export async function GET(_request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "purchase.view" });
    const { id } = await params;
    const branchId = await resolveBranchReadScope(user);
    const invoice = await prisma.supplierInvoice.findFirst({
      where: { id, tenantId: user.tenantId, ...(branchId ? { branchId } : {}) },
      include: supplierInvoiceInclude,
    });
    if (!invoice) return NextResponse.json({ error: "فاتورة المورد غير موجودة" }, { status: 404 });
    return NextResponse.json({ supplierInvoice: serializeSupplierInvoice(invoice) });
  } catch (error) {
    return apiError(error);
  }
}
