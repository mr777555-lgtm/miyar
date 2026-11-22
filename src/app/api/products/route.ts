import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { assertOwned } from "@/lib/tenant";

const productSchema = z.object({
  name: z.string().min(1),
  nameAr: z.string().optional(),
  sku: z.string().optional(),
  barcode: z.string().optional(),
  categoryId: z.string().uuid().optional().nullable(),
  salePrice: z.coerce.number().nonnegative(),
  purchasePrice: z.coerce.number().nonnegative().optional(),
  vatRate: z.coerce.number().min(0).max(1).optional(),
  unit: z.enum(["PIECE", "BOX", "KG", "LITER", "METER", "SERVICE", "OTHER"]).optional(),
});

export async function GET() {
  try {
    const user = await requireAuth(undefined, { capability: "products.view" });
    const products = await prisma.product.findMany({
      where: { tenantId: user.tenantId, isActive: true },
      include: { stocks: { select: { branchId: true, quantity: true } } },
      orderBy: { name: "asc" },
    });
    return NextResponse.json({ products });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAuth(["ADMIN", "ACCOUNTANT"], { capability: "products.manage" });
    const parsed = productSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 422 });
    }
    await assertOwned(user.tenantId, { category: [parsed.data.categoryId] });
    const product = await prisma.product.create({
      data: { tenantId: user.tenantId, ...parsed.data },
    });
    return NextResponse.json(product, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
