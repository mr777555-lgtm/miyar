import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { requestComplianceCSID } from "@/lib/zatca/client";
import { sealZatcaSecret } from "@/lib/zatca/secrets";
import { takePendingPrivateKey } from "@/lib/zatca/pending-key";
import { prisma } from "@/lib/prisma";
import { logTxEvent, requestContext } from "@/lib/security/audit";
import { requireAuth } from "@/lib/rbac";
import { assertOwned } from "@/lib/tenant";

const schema = z.object({
  branchId: z.string().uuid(),
  csid: z.string().min(1),
  secret: z.string().min(1),
  otp: z.string().min(1),
});

/** طلب شهادة المطابقة (Compliance CSID) وحفظها للفرع */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(["ADMIN"], { capability: "zatca.manage" });
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 422 });

    await assertOwned(user.tenantId, { branch: [parsed.data.branchId] });
    const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId } });
    const token = Buffer.from(`${parsed.data.csid}:${parsed.data.secret}`).toString("base64");
    const result = await requestComplianceCSID(
      {
        baseUrl: tenant.zatcaApiBase ?? process.env.ZATCA_API_BASE ?? "",
        token,
      },
      { csid: parsed.data.csid, otp: parsed.data.otp },
    );

    if (!result.accepted) {
      console.error("zatca_onboarding_rejected", result.status);
      return NextResponse.json({ error: "رفضت بوابة ZATCA الطلب" }, { status: 502 });
    }

    let responseData: Record<string, string> = {};
    try {
      responseData = JSON.parse(result.body);
    } catch {
      responseData = {};
    }

    // المفتاح الخاص الوحيد الصالح لهذا الفرع هو الذي أنشأه الخادم مع CSR؛
    // لا يُقبل من المتصفح، ويُستهلك مرة واحدة فقط بعد قبول بوابة ZATCA.
    const privateKey = await takePendingPrivateKey(user.tenantId, parsed.data.branchId);
    if (!privateKey) {
      return NextResponse.json(
        { error: "لا يوجد مفتاح خاص جاهز لهذا الفرع — أنشئ CSR أولاً ثم أكمل الـ onboarding" },
        { status: 422 },
      );
    }

    const csid = responseData.csid ?? parsed.data.csid;
    const secret = responseData.secret ?? parsed.data.secret;
    const storedToken = Buffer.from(`${csid}:${secret}`).toString("base64");
    const certificateData = {
      csid,
      secret: sealZatcaSecret(secret),
      token: sealZatcaSecret(storedToken),
      privateKey: sealZatcaSecret(privateKey),
      certificate: responseData.certificate ?? null,
      isActive: true,
    };
    const auditCtx = await requestContext();

    const certificate = await prisma.$transaction(async (tx) => {
      const saved = await tx.zATCACertificate.upsert({
        where: {
          tenantId_branchId_environment: {
            tenantId: tenant.id,
            branchId: parsed.data.branchId,
            environment: tenant.zatcaEnvironment,
          },
        },
        update: certificateData,
        create: {
          tenantId: tenant.id,
          branchId: parsed.data.branchId,
          environment: tenant.zatcaEnvironment,
          // صاحب بيانات الاعتماد هو من أدخلها أول مرة؛ التحديث اللاحق لا يغيّر المُدخل.
          createdById: user.id,
          ...certificateData,
        },
      });
      await logTxEvent(tx, {
        ...auditCtx,
        type: "ZATCA_CSID_SAVED",
        severity: "critical",
        tenantId: tenant.id,
        detail: `حفظ شهادة الفرع ${parsed.data.branchId} — ${certificate.id} بواسطة ${user.name}`,
        source: "zatca",
      });
      return saved;
    });

    return NextResponse.json({ ok: true, certificateId: certificate.id });
  } catch (error) {
    return apiError(error);
  }
}
