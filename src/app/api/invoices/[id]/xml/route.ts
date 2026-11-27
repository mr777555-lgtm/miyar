import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { resolveBranchReadScope } from "@/lib/branch-scope";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

/** GET /api/invoices/:id/xml — تنزيل ملف UBL 2.1 XML */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAuth(undefined, { capability: "invoices.view" });
    const { id } = await params;
    const branchId = await resolveBranchReadScope(user);
    const invoice = await prisma.invoice.findFirst({
      where: { id, tenantId: user.tenantId, ...(branchId ? { branchId } : {}) },
      select: { invoiceNumber: true, xmlContent: true, signedXml: true },
    });
    if (!invoice) return NextResponse.json({ error: "الفاتورة غير موجودة" }, { status: 404 });

    const xml = invoice.signedXml ?? invoice.xmlContent ?? "";
    return new NextResponse(xml, {
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Content-Disposition": `attachment; filename="${invoice.invoiceNumber}.xml"`,
      },
    });
  } catch (error) {
    return apiError(error);
  }
}
