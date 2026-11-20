import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { requestComplianceCSID } from "@/lib/zatca/client";
import { prisma } from "@/lib/prisma";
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
    const user = await requireAuth(["ADMIN"]);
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
      { csid: parsed.data.csid, otp: parsed.data.otp }
    );

    if (!result.accepted) {
      console.error("zatca_onboarding_rejected", result.status, result.body);
      return NextResponse.json({ error: "رفضت بوابة ZATCA الطلب" }, { status: 502 });
    }

    let responseData: Record<string, string> = {};
    try {
      responseData = JSON.parse(result.body);
    } catch {
      responseData = {};
    }

    const certificate = await prisma.zATCACertificate.upsert({
      where: {
        tenantId_branchId_environment: {
          tenantId: tenant.id,
          branchId: parsed.data.branchId,
          environment: tenant.zatcaEnvironment,
        },
      },
      update: {
        csid: responseData.csid ?? parsed.data.csid,
        secret: responseData.secret ?? parsed.data.secret,
        token: Buffer.from(
          `${responseData.csid ?? parsed.data.csid}:${responseData.secret ?? parsed.data.secret}`
        ).toString("base64"),
        isActive: true,
      },
      create: {
        tenantId: tenant.id,
        branchId: parsed.data.branchId,
        environment: tenant.zatcaEnvironment,
        csid: responseData.csid ?? parsed.data.csid,
        secret: responseData.secret ?? parsed.data.secret,
        token: Buffer.from(
          `${responseData.csid ?? parsed.data.csid}:${responseData.secret ?? parsed.data.secret}`
        ).toString("base64"),
      },
    });

    return NextResponse.json({ ok: true, certificateId: certificate.id });
  } catch (error) {
    return apiError(error);
  }
}
