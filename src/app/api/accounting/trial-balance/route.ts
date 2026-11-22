import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { getTrialBalance } from "@/lib/accounting/trial-balance";
import { requireAuth } from "@/lib/rbac";

export async function GET(request: Request) {
  try {
    const user = await requireAuth(["ADMIN", "ACCOUNTANT"], { capability: "accounting.view" });
    const { searchParams } = new URL(request.url);
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    const result = await getTrialBalance(
      user.tenantId,
      from ? new Date(from) : undefined,
      to ? new Date(to) : undefined
    );
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}
