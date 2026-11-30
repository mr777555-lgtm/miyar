import { notFound } from "next/navigation";
import { QuotationPrintView } from "@/components/documents/QuotationPrintView";
import { quotationToSheet } from "@/lib/quotation-sheet";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { getUiTheme } from "@/lib/theme-store";

export const dynamic = "force-dynamic";

export default async function PrintQuotationPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth();
  const { id } = await params;
  const [quotation, tenant, theme] = await Promise.all([
    prisma.quotation.findFirst({
      where: { id, tenantId: user.tenantId },
      include: { customer: true, lines: { orderBy: { lineNumber: "asc" } } },
    }),
    prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId } }),
    getUiTheme(user.activeTenantId ?? user.tenantId),
  ]);
  if (!quotation) notFound();

  const data = quotationToSheet(quotation, tenant, theme);
  return <QuotationPrintView data={data} />;
}
