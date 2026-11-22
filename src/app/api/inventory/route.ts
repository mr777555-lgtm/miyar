import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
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
    const branchId = searchParams.get("branchId") ?? user.branchId ?? undefined;
    const stocks = await prisma.stock.findMany({
      where: {
        tenantId: user.tenantId,
        ...(branchId ? { branchId } : {}),
      },
      include: { product: true, branch: { select: { name: true } } },
      orderBy: { product: { name: "asc" } },
    });
    return NextResponse.json({ stocks });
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
