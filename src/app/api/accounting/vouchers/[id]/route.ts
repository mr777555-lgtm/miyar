import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { getVoucher } from "@/lib/accounting/vouchers";
import { requireAuth } from "@/lib/rbac";

type Params = { params: Promise<{ id: string }> };

/** GET /api/accounting/vouchers/[id] */
export async function GET(_request: Request, { params }: Params) {
  try {
    const user = await requireAuth(undefined, { capability: "accounting.view" });
    const { id } = await params;
    const voucher = await getVoucher(user.tenantId, id);
    return NextResponse.json({ voucher });
  } catch (error) {
    return apiError(error);
  }
}
