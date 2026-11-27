import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { parseImportError, parseProductFile } from "@/lib/import-products";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

export const runtime = "nodejs";

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 500;
const ALLOWED_EXTENSIONS = new Set(["xlsx", "xlsm", "csv", "txt", "pdf"]);

export async function POST(request: Request) {
  try {
    const user = await requireAuth(["ADMIN", "ACCOUNTANT"], { capability: "products.manage" });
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
    const ext = uploaded.name.toLowerCase().split(".").pop();
    if (!ext || !ALLOWED_EXTENSIONS.has(ext)) {
      return NextResponse.json({ error: "صيغة الملف غير مدعومة" }, { status: 422 });
    }
    const looksLikeZip = buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b &&
      (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07);
    const looksLikePdf = buffer.subarray(0, 5).toString("latin1") === "%PDF-";
    const looksLikeText = !buffer.includes(0) &&
      Buffer.from(buffer.toString("utf8"), "utf8").equals(buffer);
    if (
      (ext === "xlsx" || ext === "xlsm") && !looksLikeZip ||
      ext === "pdf" && !looksLikePdf ||
      (ext === "csv" || ext === "txt") && !looksLikeText
    ) {
      return NextResponse.json({ error: "محتوى الملف لا يطابق امتداده" }, { status: 422 });
    }

    let parsed: Awaited<ReturnType<typeof parseProductFile>>;
    try {
      parsed = await parseProductFile(buffer, uploaded.name);
    } catch (error) {
      const failure = parseImportError(error);
      console.error("product_import_parse_failed", failure.log);
      return NextResponse.json({ error: failure.message }, { status: 422 });
    }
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
