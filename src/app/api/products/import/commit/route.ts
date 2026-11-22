import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/lib/api";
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

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        try {
          const match = [
            ...(row.sku ? [{ sku: row.sku }] : []),
            ...(row.barcode ? [{ barcode: row.barcode }] : []),
          ];
          const found = match.length
            ? await tx.product.findFirst({ where: { tenantId: user.tenantId, OR: match } })
            : null;

          let categoryId: string | null = null;
          if (row.category) {
            const code = row.category.slice(0, 60);
            let category = await tx.category.findFirst({ where: { tenantId: user.tenantId, code } });
            if (!category) {
              category = await tx.category.create({
                data: { tenantId: user.tenantId, name: row.category, nameAr: row.category, code },
              });
            }
            categoryId = category.id;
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

          const product = found
            ? await tx.product.update({ where: { id: found.id }, data })
            : await tx.product.create({
                data: {
                  tenantId: user.tenantId,
                  sku: row.sku || null,
                  barcode: row.barcode || null,
                  ...data,
                },
              });
          if (found) updated++;
          else created++;

          const where = { branchId_productId: { branchId, productId: product.id } };
          const prior = await tx.stock.findUnique({ where });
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
          const delta = row.quantity - Number(prior?.quantity ?? 0);
          if (delta !== 0) {
            await tx.stockMovement.create({
              data: {
                tenantId: user.tenantId,
                branchId,
                productId: product.id,
                type: prior ? "ADJUSTMENT" : "OPENING",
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
