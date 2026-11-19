import { notFound } from "next/navigation";
import { DocumentPrintView } from "@/components/documents/DocumentPrintView";
import { salesOrderToDocument } from "@/lib/document-print";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function PrintSalesOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth();
  const { id } = await params;
  const [order, tenant] = await Promise.all([
    prisma.salesOrder.findFirst({
      where: { id, tenantId: user.tenantId },
      include: {
        customer: true,
        quotation: { select: { number: true } },
        lines: { orderBy: { lineNumber: "asc" } },
      },
    }),
    prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId } }),
  ]);
  if (!order) notFound();

  const data = salesOrderToDocument(order, tenant);
  return <DocumentPrintView data={data} title="طباعة أمر البيع" />;
}
