import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { resolveBranchReadScope } from "@/lib/branch-scope";
import { hasCapability } from "@/lib/capabilities";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { paginationMeta, parsePaging } from "@/lib/pagination";
import { assertOwned } from "@/lib/tenant";

/** حروف الأرقام العربية/الفارسية تُطبع أحياناً من لوحة المفاتيح بدل 0-9. */
const latinDigits = (value: string) => value.replace(/[٠-٩۰-۹]/g, (digit) => {
  const code = digit.charCodeAt(0);
  return String.fromCharCode((code >= 0x06f0 ? code - 0x06f0 : code - 0x0660) + 0x30);
});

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
    const q = latinDigits((params.get("q") ?? "").trim().slice(0, 120));
    const rawBranchId = params.get("branchId");
    if (rawBranchId && !z.string().uuid().safeParse(rawBranchId).success) {
      return NextResponse.json({ error: "معرّف الفرع غير صالح" }, { status: 422 });
    }
    const branchId = await resolveBranchReadScope(user, rawBranchId);
    // سعر التكلفة معلومة تجارية: لا تُعرض لكل حامل صلاحية عرض المنتجات.
    const maySeeCost =
      user.isPlatformAdmin ||
      (await hasCapability(user.tenantId, user.role, "products.manage", user.branchId)) ||
      (await hasCapability(user.tenantId, user.role, "accounting.view", user.branchId));
    // حرف واحد لا يبرر مسحاً كاملاً للمنتجات؛ الباركود/SKU يطابقان بالبداية.
    const search = q.length >= 2 ? q : "";
    const where = {
      tenantId: user.tenantId,
      isActive: true,
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" as const } },
              { nameAr: { contains: search, mode: "insensitive" as const } },
              { sku: { startsWith: search, mode: "insensitive" as const } },
              { barcode: { startsWith: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };
    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where,
        include: {
          stocks: {
            ...(branchId ? { where: { branchId } } : {}),
            select: { branchId: true, quantity: true },
          },
        },
        orderBy: { name: "asc" },
        take: paging.take,
        skip: paging.skip,
      }),
      prisma.product.count({ where }),
    ]);
    const visible = maySeeCost
      ? products
      : products.map(({ purchasePrice: _purchasePrice, ...product }) => product);
    return NextResponse.json({ products: visible, pagination: paginationMeta(total, paging) });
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
