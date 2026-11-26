import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { paginationMeta, parsePaging } from "@/lib/pagination";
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

export async function GET(request: Request) {
  try {
    const user = await requireAuth(undefined, { capability: "products.view" });
    const params = new URL(request.url).searchParams;
    const paging = parsePaging(params, 200, 500);
    const q = (params.get("q") ?? "").trim().slice(0, 120);
    const where = {
      tenantId: user.tenantId,
      isActive: true,
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" as const } },
              { nameAr: { contains: q, mode: "insensitive" as const } },
              { sku: { contains: q, mode: "insensitive" as const } },
              { barcode: { contains: q, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };
    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where,
        include: { stocks: { select: { branchId: true, quantity: true } } },
        orderBy: { name: "asc" },
        take: paging.take,
        skip: paging.skip,
      }),
      prisma.product.count({ where }),
    ]);
    return NextResponse.json({ products, pagination: paginationMeta(total, paging) });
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
