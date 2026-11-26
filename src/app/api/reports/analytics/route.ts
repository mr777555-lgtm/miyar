import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import {
  buildAging,
  buildCashForecast,
  dayValue,
  defaultRange,
  parseRange,
  periodDelta,
} from "@/lib/analytics";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

export const runtime = "nodejs";

const STATUSES = ["ISSUED", "REPORTED", "CLEARED"] as const;
const MAX_RECEIVABLES = 2000;
const DAY = 86_400_000;

/** تحليلات إدارية على نافذة زمنية محددة — كل الاستعلامات محصورة بالشركة النشطة. */
export async function GET(request: Request) {
  try {
    const user = await requireAuth(["ADMIN", "ACCOUNTANT"], { capability: "reports.view" });
    const params = new URL(request.url).searchParams;
    const fallback = defaultRange();
    const range = parseRange(params.get("from") ?? fallback.from, params.get("to") ?? fallback.to, 366);
    if (!range) {
      return NextResponse.json({ error: "نافذة التاريخ غير صالحة (YYYY-MM-DD، من ≤ إلى، حتى 366 يوماً)" }, { status: 422 });
    }

    const days = Math.round((dayValue(range.to) - dayValue(range.from)) / DAY) + 1;
    const currentWindow = { gte: range.from, lte: new Date(dayValue(range.to) + DAY - 1) };
    const previousWindow = {
      gte: new Date(dayValue(range.from) - days * DAY),
      lte: new Date(dayValue(range.from) - 1),
    };
    const common = { tenantId: user.tenantId, status: { in: [...STATUSES] } };

    const [rows, current, previous, groups] = await Promise.all([
      prisma.invoice.findMany({
        where: { ...common, amountDue: { gt: 0 } },
        select: { issueDate: true, dueDate: true, amountDue: true },
        orderBy: { issueDate: "desc" },
        take: MAX_RECEIVABLES,
      }),
      prisma.invoice.aggregate({
        where: { ...common, issueDate: currentWindow },
        _sum: { totalIncludingVat: true },
      }),
      prisma.invoice.aggregate({
        where: { ...common, issueDate: previousWindow },
        _sum: { totalIncludingVat: true },
      }),
      prisma.invoice.groupBy({
        by: ["customerId"],
        where: { ...common, issueDate: currentWindow, customerId: { not: null } },
        _sum: { totalIncludingVat: true },
        _count: { _all: true },
        orderBy: { _sum: { totalIncludingVat: "desc" } },
        take: 5,
      }),
    ]);

    const customerIds = groups.map((group) => group.customerId).filter((id): id is string => Boolean(id));
    const customers = customerIds.length
      ? await prisma.customer.findMany({
          where: { tenantId: user.tenantId, id: { in: customerIds } },
          select: { id: true, name: true, nameAr: true },
          take: customerIds.length,
        })
      : [];
    const names = new Map(customers.map((customer) => [customer.id, customer.nameAr ?? customer.name]));

    const receivables = rows.map((row) => ({
      dueDate: row.dueDate,
      issueDate: row.issueDate,
      amountDue: Number(row.amountDue),
    }));
    const currentCents = Math.round(Number(current._sum.totalIncludingVat ?? 0) * 100);
    const previousCents = Math.round(Number(previous._sum.totalIncludingVat ?? 0) * 100);

    return NextResponse.json({
      range: { from: range.from.toISOString().slice(0, 10), to: range.to.toISOString().slice(0, 10) },
      aging: buildAging(receivables, range.to),
      forecast: buildCashForecast(receivables, range.from, 4),
      comparison: periodDelta(currentCents, previousCents),
      topCustomers: groups.map((group) => ({
        id: group.customerId,
        name: names.get(group.customerId ?? "") ?? "—",
        invoices: group._count._all,
        amountCents: Math.round(Number(group._sum.totalIncludingVat ?? 0) * 100),
      })),
      truncated: rows.length === MAX_RECEIVABLES,
    });
  } catch (error) {
    return apiError(error);
  }
}
