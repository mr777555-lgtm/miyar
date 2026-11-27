import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { requireAuth } from "@/lib/rbac";

export const runtime = "nodejs";

const SHEET_PATH = path.join(process.cwd(), "assets", "design-office", "amper-cable.xlsx");
const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const ARABIC_NAME = encodeURIComponent("حسابات الامبير والكيبل.xlsx");

/** شيت الحسابات المرفق بمكتب التصميم: يُحمَّل كما هو بمعادلاته، ولا يُعدَّل على الخادم. */
export async function GET() {
  try {
    await requireAuth(undefined, { capability: "pump.use" });
    const file = await fs.readFile(SHEET_PATH);
    return new NextResponse(Buffer.from(file) as unknown as BodyInit, {
      headers: {
        "content-type": XLSX_TYPE,
        "content-disposition": `attachment; filename="miyar-amper-cable.xlsx"; filename*=UTF-8''${ARABIC_NAME}`,
        "cache-control": "private, no-store",
      },
    });
  } catch (error) {
    return apiError(error);
  }
}
