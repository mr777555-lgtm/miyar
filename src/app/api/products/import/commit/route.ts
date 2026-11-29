import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
import {
  applyImportBatch,
  planImportChunk,
  planStockChanges,
  remapRacedProducts,
} from "@/lib/import-batch";
import { buildImportIndex, findExistingProducts } from "@/lib/import-index";
import {
  IMPORT_COMMIT_CHUNK,
  IMPORT_MAX_ROWS,
  IMPORT_TX_MAX_WAIT_MS,
  IMPORT_TX_TIMEOUT_MS,
} from "@/lib/import-limits";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { logSecurityEvent, logTxEvent, requestContext } from "@/lib/security/audit";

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

type ChunkReport = { created: number; updated: number; stockUpdated: number; errors: string[] };
const chunkLabel = (start: number, length: number) => `${start + 1}-${start + length}`;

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
    let complete = true;

    // الدفعات تحفظ التقدّم وتجنّب معاملة ضخمة تتجاوز مهلة Prisma في الملفات الكبيرة.
    // الصفوف المكررة عبر الدفعات تُرَى من قاعدة البيانات في الدفعة التالية.
    for (let start = 0; start < rows.length; start += IMPORT_COMMIT_CHUNK) {
      const chunk = rows.slice(start, start + IMPORT_COMMIT_CHUNK);
      const label = chunkLabel(start, chunk.length);
      let chunkReport: ChunkReport;
      try {
        chunkReport = await prisma.$transaction(
          async (tx): Promise<ChunkReport> => {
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

            // الفئات الجديدة للدفعة كاملة في استعلام واحد بدل create لكل صف.
            const knownCodes = new Set(existingCategories.map((category) => category.code));
            const missingCodes = categoryCodes.filter((code) => !knownCodes.has(code));
            const displayNames = new Map<string, string>();
            for (const row of chunk) {
              const code = row.category.slice(0, 60);
              if (code && !displayNames.has(code)) displayNames.set(code, row.category);
            }
            if (missingCodes.length) {
              await tx.category.createMany({
                data: missingCodes.map((code) => ({
                  tenantId: user.tenantId,
                  name: displayNames.get(code) ?? code,
                  nameAr: displayNames.get(code) ?? code,
                  code,
                })),
                skipDuplicates: true,
              });
            }
            const categories = missingCodes.length
              ? await tx.category.findMany({
                  where: { tenantId: user.tenantId, code: { in: missingCodes } },
                  select: { id: true, code: true },
                })
              : [];
            const index = buildImportIndex(existingProducts, [...existingCategories, ...categories], []);

            const plan = planImportChunk(chunk, index);

            if (plan.newProducts.length) {
              await tx.product.createMany({
                data: plan.newProducts.map((product) => ({
                  id: product.id,
                  tenantId: user.tenantId,
                  sku: product.sku || null,
                  barcode: product.barcode || null,
                  ...product.patch,
                })),
                skipDuplicates: true,
              });
              // أي منتج أنشأه طلب موازٍ بنفس الرمز يُحلَّ إلى معرّفه الحقيقي قبل ربط المخزون.
              const newSkus = [...new Set(plan.newProducts.map((p) => p.sku).filter(Boolean))] as string[];
              const newBarcodes = [...new Set(plan.newProducts.map((p) => p.barcode).filter(Boolean))] as string[];
              const resolved = await findExistingProducts(tx, user.tenantId, newSkus, newBarcodes);
              remapRacedProducts(plan, index, resolved);
            }

            const productIds = [...new Set(plan.products.map((product) => product.id))];
            const stocks = productIds.length
              ? await tx.stock.findMany({
                  where: { tenantId: user.tenantId, branchId, productId: { in: productIds } },
                  select: { productId: true, quantity: true },
                })
              : [];
            const initialStocks = new Map(stocks.map((row) => [row.productId, Number(row.quantity)]));
            const stockPlan = planStockChanges(plan.products, initialStocks);
            await applyImportBatch(tx, user.tenantId, branchId, plan, stockPlan, true);

            await logTxEvent(tx, {
              ...auditCtx,
              type: "PRODUCT_IMPORT",
              severity: errors.length ? "warning" : "info",
              tenantId: user.tenantId,
              detail: `استيراد صفوف ${label} | جديد ${plan.newProducts.length} | محدَّث ${plan.updates.length} | أخطاء ${errors.length}`,
              source: "import",
            });
            return {
              created: plan.newProducts.length,
              updated: plan.updates.length,
              stockUpdated: productIds.length,
              errors,
            };
          },
          { maxWait: IMPORT_TX_MAX_WAIT_MS, timeout: IMPORT_TX_TIMEOUT_MS },
        );
      } catch (error) {
        complete = false;
        const message = error instanceof Error ? error.message : "خطأ غير معروف";
        report.errors.push(`فشلت الدفعة ${label}: ${message}`);
        await logSecurityEvent({
          ...auditCtx,
          type: "PRODUCT_IMPORT",
          severity: "critical",
          tenantId: user.tenantId,
          detail: `فشل استيراد صفوف ${label}: ${message}`,
          source: "import",
        });
        break;
      }

      report.created += chunkReport.created;
      report.updated += chunkReport.updated;
      report.stockUpdated += chunkReport.stockUpdated;
      report.errors.push(...chunkReport.errors);
      report.chunks++;
    }

    return NextResponse.json({ ok: complete, complete, ...report });
  } catch (error) {
    return apiError(error);
  }
}
