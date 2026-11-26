import { prisma } from "@/lib/prisma";
import type { SessionUser } from "@/lib/rbac";
import { logTxEvent, requestContext } from "@/lib/security/audit";
import { clearInvoice, reportInvoice, type SubmitResult } from "@/lib/zatca/client";
import { openZatcaSecret } from "@/lib/zatca/secrets";

export type InvoiceSubmissionOutcome =
  | { ok: true; result: SubmitResult }
  | { ok: false; status: number; error: string };

/**
 * المنطق المشترك للإبلاغ والتخليص.
 * يُستدعى مباشرةً من Route Handlers — لا عبر fetch داخلي — لأن الطلب الداخلي
 * يفتقد ترويسة Origin فيُرفض من فحص CSRF في الوسيط (middleware).
 */
export async function submitInvoiceToZatca(
  user: SessionUser,
  invoiceId: string,
  clearanceOverride?: boolean,
): Promise<InvoiceSubmissionOutcome> {
  const invoice = await prisma.invoice.findFirst({
    where: { id: invoiceId, tenantId: user.tenantId },
    include: { submissions: true },
  });
  if (!invoice) return { ok: false, status: 404, error: "الفاتورة غير موجودة" };
  // لا تُرسل فاتورة غير موقّعة إلى ZATCA تحت أي ظرف
  if (!invoice.signedXml || !invoice.invoiceHash || !invoice.xmlContent) {
    return { ok: false, status: 409, error: "الفاتورة غير موقّعة" };
  }

  const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId } });
  const certificate = await prisma.zATCACertificate.findFirst({
    where: { tenantId: user.tenantId, branchId: invoice.branchId, isActive: true },
    orderBy: { createdAt: "desc" },
  });
  const token = openZatcaSecret(certificate?.token);
  const privateKey = openZatcaSecret(certificate?.privateKey);
  if (
    !token ||
    !privateKey ||
    !certificate?.certificate ||
    (certificate.expiresAt && certificate.expiresAt <= new Date())
  ) {
    return { ok: false, status: 409, error: "لا توجد شهادة ZATCA صالحة لهذا الفرع" };
  }

  const useClearance = clearanceOverride ?? invoice.type.startsWith("STANDARD");
  const xml = invoice.signedXml ?? invoice.xmlContent;
  const config = {
    baseUrl: tenant.zatcaApiBase ?? process.env.ZATCA_API_BASE ?? "",
    token,
  };

  const result = useClearance
    ? await clearInvoice(config, {
        invoiceHash: invoice.invoiceHash,
        uuid: invoice.uuid,
        invoiceXml: xml,
        previousInvoiceHash: invoice.previousHash ?? "",
      })
    : await reportInvoice(config, {
        invoiceHash: invoice.invoiceHash,
        uuid: invoice.uuid,
        invoiceXml: xml,
      });

  const stage = useClearance ? "CLEARANCE" : "REPORTING";
  const auditCtx = await requestContext();
  await prisma.$transaction(async (tx) => {
    await tx.invoiceSubmission.create({
      data: {
        invoiceId: invoice.id,
        certificateId: certificate.id,
        stage,
        status: result.accepted ? "ACCEPTED" : "REJECTED",
        requestXml: xml,
        responseBody: result.body,
        responseCode: String(result.status),
        message: result.accepted ? undefined : result.body.slice(0, 1000),
        submittedAt: new Date(),
      },
    });

    if (result.accepted) {
      await tx.invoice.update({
        where: { id: invoice.id },
        data: { status: useClearance ? "CLEARED" : "REPORTED" },
      });
    }

    await logTxEvent(tx, {
      ...auditCtx,
      type: "ZATCA_SUBMISSION",
      severity: result.accepted ? "info" : "warning",
      tenantId: user.tenantId,
      detail: `${invoice.invoiceNumber} | ${stage} | HTTP ${result.status} | ${result.accepted ? "accepted" : "rejected"}`,
      source: "zatca",
    });
  });

  return { ok: true, result };
}
