import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { resolveBranchReadScope } from "@/lib/branch-scope";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { paginationMeta, parsePaging } from "@/lib/pagination";
import { assertOwned } from "@/lib/tenant";

const adjustSchema = z.object({
  branchId: z.string().uuid(),
  productId: z.string().uuid(),
  quantity: z.coerce.number().refine((v) => v !== 0, "الكمية يجب ألا تكون صفرًا"),
  unitCost: z.coerce.number().nonnegative().optional(),
  note: z.string().optional(),
});

export async function GET(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "inventory.view" });
    const { searchParams } = new URL(request.url);
    const paging = parsePaging(searchParams, 200, 500);
    const rawBranchId = searchParams.get("branchId");
    if (rawBranchId && !z.string().uuid().safeParse(rawBranchId).success) {
      return NextResponse.json({ error: "معرّف الفرع غير صالح" }, { status: 422 });
    }
    const branchId = await resolveBranchReadScope(user, rawBranchId);
    const q = (searchParams.get("q") ?? "").trim().slice(0, 120);
    const where = {
      tenantId: user.tenantId,
      ...(branchId ? { branchId } : {}),
      ...(q
        ? {
            product: {
              OR: [
                { name: { contains: q, mode: "insensitive" as const } },
                { nameAr: { contains: q, mode: "insensitive" as const } },
                { sku: { contains: q, mode: "insensitive" as const } },
              ],
            },
          }
        : {}),
    };
    const select = {
      id: true,
      quantity: true,
      product: { select: { name: true, nameAr: true, reorderLevel: true, purchasePrice: true } },
      branch: { select: { name: true } },
    } as const;
    const [stocks, total] = await Promise.all([
      prisma.stock.findMany({
        where,
        select,
        orderBy: { product: { name: "asc" } },
        take: paging.take,
        skip: paging.skip,
      }),
      prisma.stock.count({ where }),
    ]);
    return NextResponse.json({ stocks, pagination: paginationMeta(total, paging) });
  } catch (error) {
    return apiError(error);
  }
}

/** تسوية يدوية للمخزون مع تسجيل حركة */
export async function POST(request: Request) {
  try {
    const user = await requireAuth(["ADMIN", "ACCOUNTANT"], { capability: "inventory.manage" });
    const parsed = adjustSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 422 });
    const { branchId, productId, quantity, unitCost, note } = parsed.data;
    await assertOwned(user.tenantId, { branch: [branchId], product: [productId] });

    const result = await prisma.$transaction(async (tx) => {
      const stock = await tx.stock.upsert({
        where: { branchId_productId: { branchId, productId } },
        update: { quantity: { increment: quantity } },
        create: { tenantId: user.tenantId, branchId, productId, quantity },
      });
      await tx.stockMovement.create({
        data: {
          tenantId: user.tenantId,
          branchId,
          productId,
          type: "ADJUSTMENT",
          quantity,
          unitCost,
          note: note ?? "تسوية يدوية",
        },
      });
      return stock;
    });
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}
