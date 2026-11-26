import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { EASE_TARGET, FIT_TARGET, RECOMMEND_TARGET, feedbackSummary } from "@/lib/feedback";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

export const runtime = "nodejs";

const MAX_ROWS = 5000;
const WINDOW_DAYS = 90;

/** ملخّص مجمّع بلا أسماء أو تعليقات — لا يُستخدم للترتيب بين المستخدمين. */
export async function GET() {
  try {
    const user = await requireAuth();
    const [rows, mine] = await Promise.all([
      prisma.feedback.findMany({
        where: { tenantId: user.tenantId },
        select: { ease: true, fit: true, recommend: true },
        orderBy: { createdAt: "desc" },
        take: MAX_ROWS,
      }),
      prisma.feedback.findFirst({
        where: {
          tenantId: user.tenantId,
          userId: user.id,
          createdAt: { gte: new Date(Date.now() - WINDOW_DAYS * 86_400_000) },
        },
        select: { id: true },
      }),
    ]);

    return NextResponse.json({
      ...feedbackSummary(rows),
      targets: { easeAvg: EASE_TARGET, fitAvg: FIT_TARGET, recommendRate: RECOMMEND_TARGET },
      submitted: Boolean(mine),
      truncated: rows.length === MAX_ROWS,
    });
  } catch (error) {
    return apiError(error);
  }
}
