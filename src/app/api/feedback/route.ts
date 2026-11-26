import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { validateFeedback } from "@/lib/feedback";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { logTxAudit } from "@/lib/security/audit-log";
import { requestContext } from "@/lib/security/audit";

export const runtime = "nodejs";

const WINDOW_DAYS = 90;

/** قياس رضا داخلي: مشاركة واحدة لكل مستخدم كل 90 يوماً، بلا تحديد هوية في الملخّص. */
export async function POST(request: Request) {
  try {
    const user = await requireAuth();
    const value = validateFeedback(await request.json().catch(() => null));
    if (!value) {
      return NextResponse.json({ error: "التقييم يجب أن يكون رقماً من 1 إلى 5 مع إجابة عن التوصية" }, { status: 422 });
    }
    const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000);
    const ctx = await requestContext();

    const record = await prisma.$transaction(async (tx) => {
      // قفل المعاملة يمنع إرسالين متزامنين من نفس المستخدم قبل أن يُكتب الأول
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`feedback:${user.tenantId}:${user.id}`})::bigint)`;
      const recent = await tx.feedback.findFirst({
        where: { tenantId: user.tenantId, userId: user.id, createdAt: { gte: since } },
        select: { id: true },
      });
      if (recent) throw new Error("FEEDBACK_REPEATED");

      const created = await tx.feedback.create({
        data: {
          tenantId: user.tenantId,
          userId: user.id,
          ease: value.ease,
          fit: value.fit,
          recommend: value.recommend,
        },
      });
      await logTxAudit(tx, {
        tenantId: user.tenantId,
        userId: user.id,
        action: "FEEDBACK_SUBMITTED",
        entity: "Feedback",
        entityId: created.id,
        changes: { ease: value.ease, fit: value.fit, recommend: value.recommend },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return created;
    });

    return NextResponse.json({ id: record.id, createdAt: record.createdAt.toISOString() }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
