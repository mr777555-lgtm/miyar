import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { requireAuth } from "@/lib/rbac";

/** POST /api/zatca/clearance — يُعاد توجيهه لنفس منطق الإرسال مع فرض التخليص */
export async function POST(request: Request) {
  try {
    await requireAuth(["ADMIN", "ACCOUNTANT"], { capability: "invoices.clearance" });
    const body = await request.json();
    const target = new URL("/api/zatca/reporting", request.url);
    const response = await fetch(target, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: request.headers.get("cookie") ?? "",
      },
      body: JSON.stringify({ ...body, clearance: true }),
    });
    return new NextResponse(await response.text(), {
      status: response.status,
      headers: { "content-type": "application/json" },
    });
  } catch (error) {
    return apiError(error);
  }
}
