import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { requireAuth } from "@/lib/rbac";
import { FIRST_INVOICE_HASH } from "@/lib/zatca/hash";
import { certificateChecks, chainChecks, sellerChecks } from "@/lib/zatca/preflight";
import { openZatcaSecret } from "@/lib/zatca/secrets";
import { prisma } from "@/lib/prisma";

/** GET /api/compliance — فحص جاهزية ZATCA وسلامة سلسلة التجزئة */
export async function GET() {
  try {
    const user = await requireAuth(undefined, { capability: "compliance.view" });
    const invoiceWhere = user.branchId
      ? { tenantId: user.tenantId, branchId: user.branchId }
      : null;
    const [tenant, certificate, invoices, invoiceCount, signedCount, clearedCount, submissions, counter] = await Promise.all([
      prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId } }),
      user.branchId
        ? prisma.zATCACertificate.findFirst({
            where: { tenantId: user.tenantId, branchId: user.branchId, isActive: true },
            orderBy: { createdAt: "desc" },
          })
        : Promise.resolve(null),
      // لا تُحمَّل نصوص XML الموقّعة هنا؛ يكفي عددها من قاعدة البيانات.
      invoiceWhere
        ? prisma.invoice.findMany({
            where: invoiceWhere,
            orderBy: { icv: "desc" },
            take: 1000,
            select: { icv: true, invoiceHash: true, previousHash: true },
          })
        : Promise.resolve([] as Array<{ icv: number; invoiceHash: string | null; previousHash: string | null }>),
      invoiceWhere ? prisma.invoice.count({ where: invoiceWhere }) : Promise.resolve(0),
      invoiceWhere
        ? prisma.invoice.count({ where: { ...invoiceWhere, signedXml: { not: null } } })
        : Promise.resolve(0),
      invoiceWhere
        ? prisma.invoice.count({ where: { ...invoiceWhere, status: "CLEARED" } })
        : Promise.resolve(0),
      prisma.invoiceSubmission.count({ where: { invoice: { tenantId: user.tenantId } } }),
      user.branchId
        ? prisma.iCVCounter.findUnique({
            where: { tenantId_branchId: { tenantId: user.tenantId, branchId: user.branchId } },
            select: { lastValue: true },
          })
        : Promise.resolve(null),
    ]);

    // chainChecks يتوقع ترتيبًا تصاعديًا حسب ICV
    const orderedInvoices = [...invoices].reverse();

    const checks = [
      ...sellerChecks(tenant),
      ...certificateChecks(
        certificate
          ? { ...certificate, privateKey: openZatcaSecret(certificate.privateKey) }
          : null,
        tenant.zatcaEnvironment,
      ),
      ...chainChecks(orderedInvoices, FIRST_INVOICE_HASH),
    ];

    const last = orderedInvoices[orderedInvoices.length - 1];

    return NextResponse.json({
      checks,
      summary: {
        environment: tenant.zatcaEnvironment,
        icv: counter?.lastValue ?? 0,
        invoiceCount,
        chainWindow: orderedInvoices.length, // آخر 1000 فاتورة فقط تُفحص سلسلتها محلياً
        signedCount,
        submittedCount: submissions,
        clearedCount,
        lastHash: last?.invoiceHash ?? FIRST_INVOICE_HASH,
        chainValid: checks.every((c) => c.id !== "chain" || c.status === "pass"),
      },
    });
  } catch (error) {
    return apiError(error);
  }
}
