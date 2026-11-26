import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { buildCashStatement } from "@/lib/accounting/cash-statement";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { documentNumber } from "@/lib/sequence";
import { logTxEvent } from "@/lib/security/audit";

const daySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  });

const dateSchema = z.object({ date: daySchema.optional() });
const today = () => new Date().toISOString().slice(0, 10);

function requireBranch(branchId: string | null): string {
  if (!branchId) throw new Error("POS_BRANCH_REQUIRED");
  return branchId;
}

/** جلسة اليوم الحالية + كشف نقد الفرع/المستخدم — للكاشير دون صلاحية accounting.view */
export async function GET(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "pos.session.close" });
    const branchId = requireBranch(user.branchId);
    const parsed = dateSchema.safeParse({
      date: new URL(request.url).searchParams.get("date") || undefined,
    });
    if (!parsed.success) return NextResponse.json({ error: "التاريخ غير صالح" }, { status: 422 });
    const businessDate = parsed.data.date ?? today();

    const [session, statement] = await Promise.all([
      prisma.posSession.findUnique({
        where: {
          tenantId_branchId_userId_businessDate: {
            tenantId: user.tenantId,
            branchId,
            userId: user.id,
            businessDate,
          },
        },
      }),
      buildCashStatement(user.tenantId, {
        branchId,
        userId: user.id,
        accountKind: "CASH",
        from: businessDate,
        to: businessDate,
      }),
    ]);

    return NextResponse.json({
      date: businessDate,
      session,
      statement: {
        opening: statement.opening,
        inflow: statement.inflow,
        outflow: statement.outflow,
        net: statement.net,
        closing: statement.closing,
        totalCount: statement.totalCount,
        entries: statement.entries,
        truncated: statement.truncated,
      },
    });
  } catch (error) {
    return apiError(error);
  }
}

/** فتح جلسة اليوم بطريقة idempotent — تستدعيها شاشة POS عند بدء العمل */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "invoices.create" });
    const branchId = requireBranch(user.branchId);
    const body = await request.json().catch(() => ({}));
    const parsed = dateSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "التاريخ غير صالح" }, { status: 422 });
    const businessDate = parsed.data.date ?? today();

    const outcome = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${user.tenantId}:pos-session:${branchId}:${user.id}:${businessDate}`})::bigint)`;
      const existing = await tx.posSession.findUnique({
        where: {
          tenantId_branchId_userId_businessDate: {
            tenantId: user.tenantId,
            branchId,
            userId: user.id,
            businessDate,
          },
        },
      });
      if (existing) return { session: existing, created: false };

      const number = await documentNumber(tx, user.tenantId, "posSession", businessDate.slice(0, 4));
      const session = await tx.posSession.create({
        data: {
          tenantId: user.tenantId,
          branchId,
          userId: user.id,
          number,
          businessDate,
        },
      });
      await logTxEvent(tx, {
        type: "POS_SESSION_OPENED",
        severity: "info",
        detail: `فتح جلسة كاشير ${number} للفرع ${branchId} في ${businessDate}`,
        source: "api",
        tenantId: user.tenantId,
      });
      return { session, created: true };
    });

    return NextResponse.json(outcome, { status: outcome.created ? 201 : 200 });
  } catch (error) {
    return apiError(error);
  }
}
