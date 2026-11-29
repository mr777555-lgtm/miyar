import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { accountKinds } from "@/lib/accounting/voucher-accounts";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

/** GET /api/purchases/payment-accounts — حسابات نقد/بنك لاختيارها عند سداد فاتورة مورد */
export async function GET() {
  try {
    const user = await requireAuth(undefined, { capability: "purchase.view" });
    const accounts = await prisma.account.findMany({
      where: { tenantId: user.tenantId, isActive: true },
      select: { id: true, code: true, name: true, nameAr: true },
      orderBy: { code: "asc" },
    });
    return NextResponse.json({
      accounts: accounts
        .map((account) => ({ ...account, kinds: accountKinds(account) }))
        .filter((account) => account.kinds.length > 0),
    });
  } catch (error) {
    return apiError(error);
  }
}
