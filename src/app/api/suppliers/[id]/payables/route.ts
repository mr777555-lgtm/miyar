import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { invoiceBalance, payableSummary } from "@/lib/accounting/payables";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { assertOwned } from "@/lib/tenant";

type Params = { params: Promise<{ id: string }> };

/** GET /api/suppliers/:id/payables — ذمم مشتقة من الفواتير مطروحاً منها سندات الدفع */
export async function GET(_request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "purchase.view" });
    const { id } = await params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json({ error: "معرّف المورد غير صالح" }, { status: 422 });
    }
    await assertOwned(user.tenantId, { supplier: [id] });
    const invoices = await prisma.supplierInvoice.findMany({
      where: { tenantId: user.tenantId, supplierId: id },
      select: { id: true, number: true, status: true, total: true, invoiceDate: true },
      orderBy: { invoiceDate: "desc" },
    });
    const vouchers = await prisma.voucher.findMany({
      where: { tenantId: user.tenantId, supplierInvoiceId: { in: invoices.map((invoice) => invoice.id) } },
      select: { supplierInvoiceId: true, status: true, amount: true },
    });
    const summary = payableSummary(
      id,
      invoices.map((invoice) => ({ id: invoice.id, supplierId: id, status: String(invoice.status), total: Number(invoice.total) })),
      vouchers.map((voucher) => ({ supplierInvoiceId: voucher.supplierInvoiceId, status: String(voucher.status), amount: Number(voucher.amount) })),
    );
    return NextResponse.json({
      payables: summary,
      invoices: invoices.map((invoice) => ({
        id: invoice.id,
        number: invoice.number,
        invoiceDate: invoice.invoiceDate.toISOString().slice(0, 10),
        status: String(invoice.status),
        total: Number(invoice.total),
        balance: invoiceBalance(
          { id: invoice.id, supplierId: id, status: String(invoice.status), total: Number(invoice.total) },
          vouchers.map((voucher) => ({ supplierInvoiceId: voucher.supplierInvoiceId, status: String(voucher.status), amount: Number(voucher.amount) })),
        ),
      })),
    });
  } catch (error) {
    return apiError(error);
  }
}
