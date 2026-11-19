import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { requireAuth } from "@/lib/rbac";
import { FIRST_INVOICE_HASH } from "@/lib/zatca/hash";
import { certificateChecks, chainChecks, sellerChecks } from "@/lib/zatca/preflight";
import { prisma } from "@/lib/prisma";

/** GET /api/compliance — فحص جاهزية ZATCA وسلامة سلسلة التجزئة */
export async function GET() {
  try {
    const user = await requireAuth();
    const [tenant, certificate, invoices, submissions, counter] = await Promise.all([
      prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId } }),
      user.branchId
        ? prisma.zATCACertificate.findFirst({
            where: { tenantId: user.tenantId, branchId: user.branchId, isActive: true },
            orderBy: { createdAt: "desc" },
          })
        : Promise.resolve(null),
      user.branchId
        ? prisma.invoice.findMany({
            where: { tenantId: user.tenantId, branchId: user.branchId },
            orderBy: { icv: "asc" },
            take: 1000,
            select: { icv: true, invoiceHash: true, previousHash: true, status: true },
          })
        : Promise.resolve([]),
      prisma.invoiceSubmission.count({ where: { invoice: { tenantId: user.tenantId } } }),
      user.branchId
        ? prisma.iCVCounter.findUnique({
            where: { tenantId_branchId: { tenantId: user.tenantId, branchId: user.branchId } },
            select: { lastValue: true },
          })
        : Promise.resolve(null),
    ]);

    const checks = [
      ...sellerChecks(tenant),
      ...certificateChecks(certificate, tenant.zatcaEnvironment),
      ...chainChecks(invoices, FIRST_INVOICE_HASH),
    ];

    const last = invoices[invoices.length - 1];

    return NextResponse.json({
      checks,
      summary: {
        environment: tenant.zatcaEnvironment,
        icv: counter?.lastValue ?? 0,
        invoiceCount: invoices.length,
        signedCount: invoices.filter((i) => i.invoiceHash).length,
        submittedCount: submissions,
        clearedCount: invoices.filter((i) => i.status === "CLEARED").length,
        lastHash: last?.invoiceHash ?? FIRST_INVOICE_HASH,
        chainValid: checks.every((c) => c.id !== "chain" || c.status === "pass"),
      },
    });
  } catch (error) {
    return apiError(error);
  }
}
