import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { assertOwned } from "@/lib/tenant";

const schema = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
  nameAr: z.string().optional(),
  parentId: z.string().uuid().optional().nullable(),
  type: z.enum(["ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"]),
  nature: z.enum(["DEBIT", "CREDIT"]).optional(),
  description: z.string().optional(),
});

export async function GET() {
  try {
    const user = await requireAuth(undefined, { capability: "accounting.view" });
    const accounts = await prisma.account.findMany({
      where: { tenantId: user.tenantId },
      orderBy: { code: "asc" },
      select: {
        id: true, code: true, name: true, nameAr: true, parentId: true,
        type: true, nature: true, isSystem: true, isActive: true,
      },
    });
    return NextResponse.json({ accounts });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAuth(["ADMIN", "ACCOUNTANT"], { capability: "accounting.manage" });
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 422 });
    await assertOwned(user.tenantId, { account: [parsed.data.parentId] });
    const account = await prisma.account.create({
      data: {
        tenantId: user.tenantId,
        nature: parsed.data.type === "ASSET" || parsed.data.type === "EXPENSE" ? "DEBIT" : "CREDIT",
        ...parsed.data,
      },
    });
    return NextResponse.json(account, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
