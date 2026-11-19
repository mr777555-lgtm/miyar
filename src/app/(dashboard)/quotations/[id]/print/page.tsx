import { notFound } from "next/navigation";
import { DocumentPrintView } from "@/components/documents/DocumentPrintView";
import { quotationToDocument } from "@/lib/document-print";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function PrintQuotationPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth();
  const { id } = await params;
  const [quotation, tenant] = await Promise.all([
    prisma.quotation.findFirst({
      where: { id, tenantId: user.tenantId },
      include: { customer: true, lines: { orderBy: { lineNumber: "asc" } } },
    }),
    prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId } }),
  ]);
  if (!quotation) notFound();

  const data = quotationToDocument(quotation, tenant);
  return <DocumentPrintView data={data} title="طباعة عرض السعر" />;
}
