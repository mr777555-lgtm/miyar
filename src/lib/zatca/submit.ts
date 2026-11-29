import { prisma } from "@/lib/prisma";
import type { SessionUser } from "@/lib/rbac";
import { logTxEvent, requestContext } from "@/lib/security/audit";
import { clearInvoice, reportInvoice } from "@/lib/zatca/client";
import { publicZatcaResult, type PublicZatcaResult } from "@/lib/zatca/redact";
import { openZatcaSecret } from "@/lib/zatca/secrets";
import {
  submissionDecision,
  submissionOutcomeStatus,
  submissionStageFor,
} from "@/lib/zatca/submission-guard";

export type InvoiceSubmissionOutcome =
  | { ok: true; result: PublicZatcaResult }
  | { ok: false; status: number; error: string };

/**
 * المنطق المشترك للإبلاغ والتخليص.
 * يُستدعى مباشرةً من Route Handlers — لا عبر fetch داخلي — لأن الطلب الداخلي
 * يفتقد ترويسة Origin فيُرفض من فحص CSRF في الوسيط (middleware).
 *
 * مرحلتان: حجز سجل PENDING تحت قفل معاملة قبل النداء الخارجي، ثم تحديثه بالنتيجة.
 * أي انقطاع بين المرحلتين يترك السجل PENDING فيمنع الإرسال مجدداً حتى يُراجع يدوياً.
 */
export async function submitInvoiceToZatca(
  user: SessionUser,
  invoiceId: string,
): Promise<InvoiceSubmissionOutcome> {
  const invoice = await prisma.invoice.findFirst({
    where: { id: invoiceId, tenantId: user.tenantId },
    select: {
      id: true, uuid: true, invoiceNumber: true, branchId: true, type: true,
      signedXml: true, invoiceHash: true, previousHash: true, xmlContent: true,
    },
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

  // مرحلة ZATCA تُشتق من نوع الفاتورة على الخادم فقط، لا من مدخلات العميل.
  const stage = submissionStageFor(invoice.type);
  const useClearance = stage === "CLEARANCE";
  const xml = invoice.signedXml ?? invoice.xmlContent;
  const config = {
    baseUrl: tenant.zatcaApiBase ?? process.env.ZATCA_API_BASE ?? "",
    token,
  };
  const auditCtx = await requestContext();

  // المرحلة 1: قفل ذري + فحص السوابق + إنشاء سجل PENDING قبل أي اتصال خارجي
  const pending = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`zatca-submit:${invoice.id}:${stage}`})::bigint)`;
    const prior = await tx.invoiceSubmission.findMany({
      where: { invoiceId: invoice.id, stage, status: { not: "REJECTED" } },
      select: { status: true },
    });
    const decision = submissionDecision(prior);
    if (decision === "ALREADY") throw new Error("ZATCA_ALREADY_SUBMITTED");
    if (decision === "IN_DOUBT") throw new Error("ZATCA_SUBMISSION_IN_DOUBT");

    return tx.invoiceSubmission.create({
      data: {
        invoiceId: invoice.id,
        certificateId: certificate.id,
        stage,
        status: "PENDING",
        requestXml: xml,
      },
      select: { id: true },
    });
  });

  // المرحلة 2: النداء الخارجي بمهلة محددة (انظر lib/zatca/client.ts)
  let result;
  try {
    result = useClearance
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
  } catch {
    // فشل الاتصال لا يعني بالضرورة أن البوابة لم تستلم الطلب — نُبقي الحالة مجهولة.
    await prisma.invoiceSubmission.update({
      where: { id: pending.id },
      data: { status: "ERROR", message: "تعذّر الاتصال ببوابة ZATCA — النتيجة غير مؤكدة" },
    });
    throw new Error("ZATCA_GATEWAY_UNAVAILABLE");
  }

  // المرحلة 3: إغلاق السجل وتحديث حالة الفاتورة داخل معاملة واحدة
  // نص استجابة البوابة قد يحمل CSID/Secret؛ لا يُخزَّن ولا يُعاد كما هو.
  const publicResult = publicZatcaResult(result);
  const outcome = submissionOutcomeStatus(publicResult);
  await prisma.$transaction(async (tx) => {
    await tx.invoiceSubmission.update({
      where: { id: pending.id },
      data: {
        status: outcome,
        responseBody: JSON.stringify(publicResult),
        responseCode: String(publicResult.status),
        message: outcome === "ACCEPTED" ? null : publicResult.message,
        submittedAt: new Date(),
      },
    });

    if (outcome === "ACCEPTED") {
      await tx.invoice.update({
        where: { id: invoice.id },
        data: { status: useClearance ? "CLEARED" : "REPORTED" },
      });
    }

    await logTxEvent(tx, {
      ...auditCtx,
      type: "ZATCA_SUBMISSION",
      severity: outcome === "ACCEPTED" ? "info" : "warning",
      tenantId: user.tenantId,
      detail: `${invoice.invoiceNumber} | ${stage} | HTTP ${publicResult.status} | ${outcome.toLowerCase()}`,
      source: "zatca",
    });
  });

  return { ok: true, result: publicResult };
}
