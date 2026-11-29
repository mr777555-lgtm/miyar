import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { logTxAudit } from "@/lib/security/audit-log";
import { logTxEvent, requestContext } from "@/lib/security/audit";
import { assertOwned } from "@/lib/tenant";
import { documentNumber } from "@/lib/sequence";
import { isoDateSchema } from "@/validators/document";

const twoDecimals = (value: number) => Math.abs(Math.round(value * 100) - value * 100) < 1e-6;
const schema = z.object({
  date: isoDateSchema,
  description: z.string().optional(),
  lines: z.array(z.object({
    accountId: z.string().uuid(),
    debit: z.coerce.number().finite().nonnegative().default(0),
    credit: z.coerce.number().finite().nonnegative().default(0),
    description: z.string().optional(),
  })).min(2),
}).superRefine((data, ctx) => {
  data.lines.forEach((line, index) => {
    if ((line.debit > 0) === (line.credit > 0)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["lines", index], message: "كل سطر إما مدين أو دائن، لا الاثنان معاً ولا فارغ" });
    }
    if (!twoDecimals(line.debit) || !twoDecimals(line.credit)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["lines", index], message: "الحد الأقصى منزلتان عشريتان" });
    }
  });
});

export async function GET() {
  try {
    const user = await requireAuth(undefined, { capability: "accounting.view" });
    const entries = await prisma.journalEntry.findMany({
      where: { tenantId: user.tenantId },
      orderBy: { date: "desc" },
      take: 100,
      include: { lines: { orderBy: { lineNumber: "asc" }, include: { account: { select: { code: true, nameAr: true, name: true } } } } },
    });
    return NextResponse.json({ entries });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAuth(["ADMIN", "ACCOUNTANT"], { capability: "accounting.manage" });
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 422 });

    const { date, lines } = parsed.data;
    const debit = lines.reduce((s, l) => s + l.debit, 0);
    const credit = lines.reduce((s, l) => s + l.credit, 0);
    if (Math.abs(debit - credit) > 0.001) {
      return NextResponse.json({ error: "القيد غير متوازن: المدين لا يساوي الدائن" }, { status: 422 });
    }

    await assertOwned(user.tenantId, { account: lines.map((l) => l.accountId) });

    const auditCtx = await requestContext();
    const entry = await prisma.$transaction(async (tx) => {
      const year = date.slice(0, 4);
      const entryNumber = await documentNumber(tx, user.tenantId, "journal", year);
      const saved = await tx.journalEntry.create({
        data: {
          tenantId: user.tenantId,
          entryNumber,
          date: new Date(`${date}T00:00:00Z`),
          description: parsed.data.description,
          createdById: user.id,
          status: "POSTED",
          source: "MANUAL",
          lines: {
            create: lines.map((line, index) => ({
              lineNumber: index + 1,
              accountId: line.accountId,
              debit: line.debit,
              credit: line.credit,
              description: line.description,
            })),
          },
        },
      });
      await logTxEvent(tx, {
        ...auditCtx,
        type: "JOURNAL_POSTED",
        severity: "info",
        tenantId: user.tenantId,
        detail: `قيد يدوي ${saved.entryNumber} بواسطة ${user.id}`,
        source: "accounting",
      });
      await logTxAudit(tx, {
        tenantId: user.tenantId,
        userId: user.id,
        action: "JOURNAL_POSTED",
        entity: "JournalEntry",
        entityId: saved.id,
        changes: { entryNumber: saved.entryNumber, debit, credit },
        ip: auditCtx.ip,
        userAgent: auditCtx.userAgent,
      });
      return saved;
    });
    return NextResponse.json(entry, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
