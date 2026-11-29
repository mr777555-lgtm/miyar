import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { buildTaxDeclarationDraft } from "@/lib/accounting/tax";
import { parseRange } from "@/lib/analytics";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

const schema = z.object({
  periodLabel: z.string().min(1),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  submit: z.boolean().optional(),
});

export async function GET(request: Request) {
  try {
    const user = await requireAuth(["ADMIN", "ACCOUNTANT"], { capability: "reports.view" });
    const { searchParams } = new URL(request.url);
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    if (!from || !to) {
      const declarations = await prisma.taxDeclaration.findMany({
        where: { tenantId: user.tenantId },
        orderBy: { createdAt: "desc" },
      });
      return NextResponse.json({ declarations });
    }
    const range = parseRange(from, to, 366);
    if (!range) return NextResponse.json({ error: "نافذة التاريخ غير صالحة" }, { status: 422 });
    const draft = await buildTaxDeclarationDraft(user.tenantId, range.from, range.to);
    return NextResponse.json(draft);
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAuth(["ADMIN", "ACCOUNTANT"], { capability: "accounting.manage" });
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 422 });

    const { periodLabel, from, to, submit } = parsed.data;
    const range = parseRange(from, to, 366);
    if (!range) return NextResponse.json({ error: "نافذة التاريخ غير صالحة" }, { status: 422 });
    const period = await prisma.fiscalPeriod.findFirst({
      where: { tenantId: user.tenantId, startDate: { lte: new Date(from) }, endDate: { gte: new Date(to) } },
    });
    if (!period) throw new Error("لا توجد فترة مالية تغطي هذا النطاق");

    const draft = await buildTaxDeclarationDraft(user.tenantId, range.from, range.to);
    const declaration = await prisma.taxDeclaration.upsert({
      where: { tenantId_periodLabel: { tenantId: user.tenantId, periodLabel } },
      update: {
        totalSales: draft.totalSales,
        totalSalesVat: draft.totalSalesVat,
        totalPurchases: draft.totalPurchases,
        totalPurchasesVat: draft.totalPurchasesVat,
        netVatDue: draft.netVatDue,
        status: submit ? "SUBMITTED" : "DRAFT",
        submittedAt: submit ? new Date() : null,
      },
      create: {
        tenantId: user.tenantId,
        periodId: period.id,
        periodLabel,
        ...draft,
        status: submit ? "SUBMITTED" : "DRAFT",
        submittedAt: submit ? new Date() : null,
      },
    });
    return NextResponse.json(declaration, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
