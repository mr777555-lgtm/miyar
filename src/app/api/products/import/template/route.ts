import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { templateHeaders } from "@/lib/import-products";
import { requireAuth } from "@/lib/rbac";

export const runtime = "nodejs";

const SAMPLE = ["SKU-1001", "مضخة غاطسة 3 حصان", "مضخة غاطسة", "6901234567892", "2900", "2100", "15%", "PIECE", "12", "3", "مضخات", "ضمان سنة"];
const HELP: Record<string, string> = {
  sku: "رمز الصنف — يُستخدم لتحديث صنف موجود",
  name: "الاسم الأساسي للصنف (مطلوب)",
  nameAr: "الاسم بالعربية إن اختلف",
  barcode: "الباركود — يُستخدم أيضاً للتحديث",
  salePrice: "سعر البيع شامل الضريبة (مطلوب)",
  purchasePrice: "سعر الشراء / التكلفة",
  vatRate: "نسبة الضريبة، مثال 15% أو 0.15",
  unit: "PIECE / BOX / KG / LITER / METER / SERVICE / OTHER",
  quantity: "الكمية الحالية في الفرع المحدد",
  reorderLevel: "حد إعادة الطلب",
  category: "الفئة — تُنشأ تلقائياً إن لم تكن موجودة",
  description: "ملاحظات أو وصف إضافي",
};

export async function GET(request: Request) {
  try {
    await requireAuth(undefined, { capability: "products.manage" });
    const format = new URL(request.url).searchParams.get("format") ?? "xlsx";

    if (format === "csv") {
      const lines = [templateHeaders().join(","), SAMPLE.map((v) => `"${v}"`).join(",")];
      const csv = "\uFEFF" + lines.join("\r\n");
      return new NextResponse(csv, {
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": 'attachment; filename="miyar-products-template.csv"',
        },
      });
    }

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("المنتجات");
    sheet.addRow(templateHeaders());
    sheet.addRow(SAMPLE);
    sheet.getRow(1).font = { bold: true };
    sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF111820" } };
    sheet.getRow(1).font = { bold: true, color: { argb: "FFF8F5EC" } };
    sheet.columns.forEach((column) => { column.width = 20; });

    const guide = workbook.addWorksheet("دليل الأعمدة");
    guide.addRow(["العمود", "الوصف"]);
    for (const header of templateHeaders()) guide.addRow([header, HELP[header] ?? ""]);
    guide.getRow(1).font = { bold: true };
    guide.columns.forEach((column, i) => { column.width = i === 0 ? 20 : 70; });

    const buffer = await workbook.xlsx.writeBuffer();
    return new NextResponse(Buffer.from(buffer) as unknown as BodyInit, {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": 'attachment; filename="miyar-products-template.xlsx"',
      },
    });
  } catch (error) {
    return apiError(error);
  }
}
