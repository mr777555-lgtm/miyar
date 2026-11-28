import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { hasCapability } from "@/lib/capabilities";
import { requireAuth } from "@/lib/rbac";
import { getPumpRuns } from "@/lib/pump-runs";

export const dynamic = "force-dynamic";

/** آخر عمليات مكتب التصميم لهذه الشركة، مقروءة من سجل محلي تكتبه أداة Streamlit. */
export async function GET() {
  try {
    const user = await requireAuth(undefined, { capability: "pump.use" });
    const tenantId = user.activeTenantId ?? user.tenantId;
    const runs = await getPumpRuns(tenantId);
    const bySection: Record<string, number> = {};
    for (const row of runs) {
      bySection[row.section] = (bySection[row.section] ?? 0) + 1;
    }
    const canManageQuotations = user.isPlatformAdmin || await hasCapability(
      user.tenantId,
      user.role,
      "quotations.manage",
      user.branchId,
    );
    return NextResponse.json({ runs, bySection, total: runs.length, canManageQuotations });
  } catch (error) {
    return apiError(error);
  }
}
