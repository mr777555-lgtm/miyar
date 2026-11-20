import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { clearInvoice, reportInvoice } from "@/lib/zatca/client";

const schema = z.object({
  invoiceId: z.string().uuid(),
  /** استخدام التخليص بدل الإبلاغ للفواتير الضريبية */
  clearance: z.boolean().optional(),
});

/** POST /api/zatca/reporting — إرسال الفاتورة إلى بوابة ZATCA */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(["ADMIN", "ACCOUNTANT"]);
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 422 });
    }

    const invoice = await prisma.invoice.findFirst({
      where: { id: parsed.data.invoiceId, tenantId: user.tenantId },
      include: {
        submissions: true,
      },
    });
    if (!invoice) return NextResponse.json({ error: "الفاتورة غير موجودة" }, { status: 404 });
    // لا تُرسل فاتورة غير موقّعة إلى ZATCA تحت أي ظرف
    if (!invoice.signedXml || !invoice.invoiceHash || !invoice.xmlContent) {
      return NextResponse.json({ error: "الفاتورة غير موقّعة" }, { status: 409 });
    }

    const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId } });
    const certificate = await prisma.zATCACertificate.findFirst({
      where: { tenantId: user.tenantId, branchId: invoice.branchId, isActive: true },
      orderBy: { createdAt: "desc" },
    });
    if (
      !certificate?.token ||
      !certificate.privateKey ||
      !certificate.certificate ||
      (certificate.expiresAt && certificate.expiresAt <= new Date())
    ) {
      return NextResponse.json({ error: "لا توجد شهادة ZATCA صالحة لهذا الفرع" }, { status: 409 });
    }

    const config = {
      baseUrl: tenant.zatcaApiBase ?? process.env.ZATCA_API_BASE ?? "",
      token: certificate.token,
    };
    const xml = invoice.signedXml ?? invoice.xmlContent;

    const useClearance = parsed.data.clearance ?? invoice.type.startsWith("STANDARD");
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

    await prisma.invoiceSubmission.create({
      data: {
        invoiceId: invoice.id,
        certificateId: certificate.id,
        stage: useClearance ? "CLEARANCE" : "REPORTING",
        status: result.accepted ? "ACCEPTED" : "REJECTED",
        requestXml: xml,
        responseBody: result.body,
        responseCode: String(result.status),
        message: result.accepted ? undefined : result.body.slice(0, 1000),
        submittedAt: new Date(),
      },
    });

    if (result.accepted) {
      await prisma.invoice.update({
        where: { id: invoice.id },
        data: { status: useClearance ? "CLEARED" : "REPORTED" },
      });
    }

    return NextResponse.json(result, { status: result.ok ? 200 : 502 });
  } catch (error) {
    return apiError(error);
  }
}
