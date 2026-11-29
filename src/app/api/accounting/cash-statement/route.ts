import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { buildCashStatement } from "@/lib/accounting/cash-statement";
import { parseRange, defaultRange } from "@/lib/analytics";
import { requireAuth } from "@/lib/rbac";
import { assertOwned } from "@/lib/tenant";
import { riyadhDateKey } from "@/lib/utils";

const daySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "التاريخ غير صالح")
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, "التاريخ غير صالح");

const querySchema = z.object({
  branchId: z.string().uuid().optional(),
  userId: z.string().uuid().optional(),
  accountKind: z.enum(["CASH", "BANK"]).optional(),
  from: daySchema.optional(),
  to: daySchema.optional(),
});

/** GET /api/accounting/cash-statement — كشف نقد/بنك لفرع ومستخدم ومصدر محددين */
export async function GET(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "accounting.view" });
    const params = new URL(request.url).searchParams;
    const parsed = querySchema.safeParse({
      branchId: params.get("branchId") || undefined,
      userId: params.get("userId") || undefined,
      accountKind: params.get("accountKind") || undefined,
      from: params.get("from") || undefined,
      to: params.get("to") || undefined,
    });
    if (!parsed.success) {
      return NextResponse.json(
        { error: "معاملات الكشف غير صالحة", details: parsed.error.flatten() },
        { status: 422 },
      );
    }

    const filters = parsed.data;
    await assertOwned(user.tenantId, {
      branch: [filters.branchId],
      user: [filters.userId],
    });

    // غياب النافذة لا يعني كل التاريخ؛ افتراض 90 يوماً بحد أقصى 366 يوماً.
    const fallback = defaultRange(riyadhDateKey());
    const range = parseRange(filters.from ?? fallback.from, filters.to ?? fallback.to, 366);
    if (!range) {
      return NextResponse.json({ error: "نافذة التاريخ غير صالحة" }, { status: 422 });
    }

    const statement = await buildCashStatement(user.tenantId, {
      ...filters,
      from: range.from.toISOString().slice(0, 10),
      to: range.to.toISOString().slice(0, 10),
    });
    return NextResponse.json(statement);
  } catch (error) {
    return apiError(error);
  }
}
