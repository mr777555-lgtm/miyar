import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { parseProductFile } from "@/lib/import-products";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

export const runtime = "nodejs";

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 500;

export async function POST(request: Request) {
  try {
    const user = await requireAuth(["ADMIN", "ACCOUNTANT"]);
    const form = await request.formData();
    const file = form.get("file");
    if (!file || typeof file === "string" || typeof (file as File).arrayBuffer !== "function") {
      return NextResponse.json({ error: "لم يتم اختيار ملف" }, { status: 422 });
    }
    const uploaded = file as File;
    if (uploaded.size > MAX_BYTES) {
      return NextResponse.json({ error: "حجم الملف يتجاوز 5 ميجابايت" }, { status: 422 });
    }

    const buffer = Buffer.from(await uploaded.arrayBuffer());
    const parsed = await parseProductFile(buffer, uploaded.name);
    if (parsed.rows.length > MAX_ROWS) {
      return NextResponse.json({ error: `عدد الصفوف ${parsed.rows.length} يتجاوز الحد المسموح (${MAX_ROWS})` }, { status: 422 });
    }

    // تحديد الأصناف الموجودة مسبقاً ليظهر في المعاينة «تحديث» بدلاً من «جديد»
    const keys: { sku?: string; barcode?: string }[] = [];
    for (const row of parsed.rows) {
      if (row.sku || row.barcode) keys.push({ sku: row.sku || undefined, barcode: row.barcode || undefined });
    }
    const conditions = keys.flatMap((k) => [
      ...(k.sku ? [{ sku: k.sku }] : []),
      ...(k.barcode ? [{ barcode: k.barcode }] : []),
    ]);
    const found = conditions.length
      ? await prisma.product.findMany({
          where: { tenantId: user.tenantId, OR: conditions },
          select: { sku: true, barcode: true },
        })
      : [];
    const knownSkus = new Set(found.map((p) => p.sku).filter(Boolean));
    const knownBarcodes = new Set(found.map((p) => p.barcode).filter(Boolean));

    const branches = await prisma.branch.findMany({
      where: { tenantId: user.tenantId },
      select: { id: true, name: true, code: true },
      orderBy: { name: "asc" },
    });

    return NextResponse.json({
      source: parsed.source,
      sheet: parsed.sheet ?? null,
      warnings: parsed.warnings,
      branches,
      defaultBranchId: user.branchId ?? branches[0]?.id ?? null,
      rows: parsed.rows.map((row) => ({
        ...row,
        existing: knownSkus.has(row.sku) || knownBarcodes.has(row.barcode),
      })),
    });
  } catch (error) {
    return apiError(error);
  }
}
