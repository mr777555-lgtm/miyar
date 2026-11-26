import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { buildImportIndex, indexedProductId, registerProduct, registerStock } from "@/lib/import-index";
import { requireAuth } from "@/lib/rbac";
import { logTxEvent, requestContext } from "@/lib/security/audit";

export const runtime = "nodejs";

const unitEnum = z.enum(["PIECE", "BOX", "KG", "LITER", "METER", "SERVICE", "OTHER"]);

const rowSchema = z.object({
  name: z.string().trim().min(1),
  nameAr: z.string().trim().optional().default(""),
  sku: z.string().trim().optional().default(""),
  barcode: z.string().trim().optional().default(""),
  salePrice: z.coerce.number().nonnegative(),
  purchasePrice: z.coerce.number().nonnegative().nullable().optional(),
  vatRate: z.coerce.number().min(0).max(1).default(0.15),
  unit: unitEnum.default("PIECE"),
  quantity: z.coerce.number().default(0),
  reorderLevel: z.coerce.number().nonnegative().default(0),
  category: z.string().trim().optional().default(""),
  description: z.string().trim().optional().default(""),
});

const importSchema = z.object({
  branchId: z.string().uuid(),
  rows: z.array(rowSchema).min(1).max(500),
});

export async function POST(request: Request) {
  try {
    const user = await requireAuth(["ADMIN", "ACCOUNTANT"], { capability: "products.manage" });
    const parsed = importSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "بيانات غير صالحة — راجع الأعمدة المعدّلة" }, { status: 422 });
    }
    const { branchId, rows } = parsed.data;

    const branch = await prisma.branch.findFirst({
      where: { id: branchId, tenantId: user.tenantId },
      select: { id: true },
    });
    if (!branch) {
      return NextResponse.json({ error: "الفرع غير صالح لهذا الحساب" }, { status: 422 });
    }

    const auditCtx = await requestContext();
    const report = await prisma.$transaction(async (tx) => {
      let created = 0;
      let updated = 0;
      let stockUpdated = 0;
      const errors: string[] = [];

      // دفعة واحدة للفهارس بدل 4–5 استعلامات لكل صف (N+1).
      const skus = [...new Set(rows.map((r) => r.sku).filter(Boolean))];
      const barcodes = [...new Set(rows.map((r) => r.barcode).filter(Boolean))];
      const categoryCodes = [...new Set(rows.map((r) => r.category.slice(0, 60)).filter(Boolean))];
      const existingProducts = await tx.product.findMany({
        where: {
          tenantId: user.tenantId,
          OR: [
            ...(skus.length ? [{ sku: { in: skus } }] : []),
            ...(barcodes.length ? [{ barcode: { in: barcodes } }] : []),
          ],
        },
        select: { id: true, sku: true, barcode: true },
      });
      const existingCategories = categoryCodes.length
        ? await tx.category.findMany({
            where: { tenantId: user.tenantId, code: { in: categoryCodes } },
            select: { id: true, code: true },
          })
        : [];
      const seed = buildImportIndex(existingProducts, existingCategories, []);
      const knownProductIds = [...new Set([...seed.products.values()])];
      const stocks = knownProductIds.length
        ? await tx.stock.findMany({
            where: { tenantId: user.tenantId, branchId, productId: { in: knownProductIds } },
            select: { productId: true, quantity: true },
          })
        : [];
      const index = buildImportIndex(existingProducts, existingCategories, stocks);

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        try {
          const foundId = indexedProductId(index, row.sku, row.barcode);

          let categoryId: string | null = null;
          if (row.category) {
            const code = row.category.slice(0, 60);
            const existingCategoryId = index.categories.get(code);
            if (existingCategoryId) {
              categoryId = existingCategoryId;
            } else {
              const category = await tx.category.create({
                data: { tenantId: user.tenantId, name: row.category, nameAr: row.category, code },
                select: { id: true },
              });
              index.categories.set(code, category.id);
              categoryId = category.id;
            }
          }

          const data = {
            name: row.name,
            nameAr: row.nameAr || null,
            categoryId,
            salePrice: row.salePrice,
            purchasePrice: row.purchasePrice ?? 0,
            vatRate: row.vatRate,
            unit: row.unit,
            reorderLevel: row.reorderLevel,
            description: row.description || null,
          };

          const select = { id: true, sku: true, barcode: true } as const;
          const product = foundId
            ? await tx.product.update({ where: { id: foundId }, data, select })
            : await tx.product.create({
                data: {
                  tenantId: user.tenantId,
                  sku: row.sku || null,
                  barcode: row.barcode || null,
                  ...data,
                },
                select,
              });
          if (foundId) updated++;
          else created++;
          registerProduct(index, product);

          const where = { branchId_productId: { branchId, productId: product.id } };
          const priorQuantity = index.stocks.get(product.id);
          await tx.stock.upsert({
            where,
            update: { quantity: row.quantity },
            create: {
              tenantId: user.tenantId,
              branchId,
              productId: product.id,
              quantity: row.quantity,
              reserved: 0,
            },
          });
          registerStock(index, product.id, row.quantity); // صفوف مكررة في نفس الملف ترى الرصيد المحدَّث
          const delta = row.quantity - (priorQuantity ?? 0);
          if (delta !== 0) {
            await tx.stockMovement.create({
              data: {
                tenantId: user.tenantId,
                branchId,
                productId: product.id,
                type: priorQuantity !== undefined ? "ADJUSTMENT" : "OPENING",
                quantity: delta,
                unitCost: row.purchasePrice ?? null,
                reference: "IMPORT",
                note: `استيراد أصناف${row.sku ? ` — ${row.sku}` : ""}`,
              },
            });
          }
          stockUpdated++;
        } catch (rowError) {
          errors.push(`الصف ${i + 1}: ${rowError instanceof Error ? rowError.message : "تعذّر الحفظ"}`);
        }
      }
      await logTxEvent(tx, {
        ...auditCtx,
        type: "PRODUCT_IMPORT",
        severity: errors.length ? "warning" : "info",
        tenantId: user.tenantId,
        detail: `استيراد ${rows.length} صفًا | جديد ${created} | محدَّث ${updated} | مخزون ${stockUpdated} | أخطاء ${errors.length}`,
        source: "import",
      });
      return { created, updated, stockUpdated, errors };
    });

    return NextResponse.json({ ok: true, ...report });
  } catch (error) {
    return apiError(error);
  }
}
