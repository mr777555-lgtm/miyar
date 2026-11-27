import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import {
  buildImportIndex,
  findExistingProducts,
  indexedProductId,
  registerProduct,
  registerStock,
} from "@/lib/import-index";
import {
  IMPORT_COMMIT_CHUNK,
  IMPORT_MAX_ROWS,
  IMPORT_TX_MAX_WAIT_MS,
  IMPORT_TX_TIMEOUT_MS,
} from "@/lib/import-limits";
import { prisma } from "@/lib/prisma";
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
  rows: z.array(rowSchema).min(1).max(IMPORT_MAX_ROWS),
});

type ImportRow = z.infer<typeof rowSchema>;
type ChunkReport = { created: number; updated: number; stockUpdated: number; errors: string[] };

/** رسائل صف ثابتة: لا يُعاد نص استثناء Prisma إلى المتصفح. */
function rowError(error: unknown): string {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    return "رمز الصنف أو الباركود مكرر";
  }
  return "تعذّر حفظ الصف";
}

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
    const report: ChunkReport & { chunks: number } = {
      created: 0,
      updated: 0,
      stockUpdated: 0,
      errors: [],
      chunks: 0,
    };

    // الدفعات تحفظ التقدّم وتجنّب معاملة ضخمة تتجاوز مهلة Prisma في الملفات الكبيرة.
    // الصفوف المكررة عبر الدفعات تُرَى من قاعدة البيانات في الدفعة التالية.
    for (let start = 0; start < rows.length; start += IMPORT_COMMIT_CHUNK) {
      const chunk = rows.slice(start, start + IMPORT_COMMIT_CHUNK);
      const chunkReport = await prisma.$transaction(
        async (tx): Promise<ChunkReport> => {
          let created = 0;
          let updated = 0;
          let stockUpdated = 0;
          const errors: string[] = [];

          const skus = [...new Set(chunk.map((r) => r.sku).filter(Boolean))] as string[];
          const barcodes = [...new Set(chunk.map((r) => r.barcode).filter(Boolean))] as string[];
          const categoryCodes = [...new Set(chunk.map((r) => r.category.slice(0, 60)).filter(Boolean))];
          const existingProducts = await findExistingProducts(tx, user.tenantId, skus, barcodes);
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

          for (let i = 0; i < chunk.length; i++) {
            const row: ImportRow = chunk[i];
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
            } catch (error) {
              errors.push(`الصف ${start + i + 1}: ${rowError(error)}`);
            }
          }

          await logTxEvent(tx, {
            ...auditCtx,
            type: "PRODUCT_IMPORT",
            severity: errors.length ? "warning" : "info",
            tenantId: user.tenantId,
            detail: `استيراد صفوف ${start + 1}-${start + chunk.length} | جديد ${created} | محدَّث ${updated} | أخطاء ${errors.length}`,
            source: "import",
          });
          return { created, updated, stockUpdated, errors };
        },
        { maxWait: IMPORT_TX_MAX_WAIT_MS, timeout: IMPORT_TX_TIMEOUT_MS },
      );

      report.created += chunkReport.created;
      report.updated += chunkReport.updated;
      report.stockUpdated += chunkReport.stockUpdated;
      report.errors.push(...chunkReport.errors);
      report.chunks++;
    }

    return NextResponse.json({ ok: true, ...report });
  } catch (error) {
    return apiError(error);
  }
}
