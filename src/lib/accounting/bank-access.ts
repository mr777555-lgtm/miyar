import { resolveBranchReadScope } from "@/lib/branch-scope";
import { requireAuth, type SessionUser } from "@/lib/rbac";
import type { BankActor } from "./bank-reconciliation-core";

/** قراءة الكشوف: مصفوفة (الشركة، الدور) + تقاطع الفرع الصارم. */
export async function requireBankViewer(request: Request) {
  const user = await requireAuth(undefined, { capability: "accounting.view" });
  const requested = new URL(request.url).searchParams.get("branchId");
  if (requested && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requested)) {
    throw new Error("BRANCH_SCOPE_DENIED");
  }
  const scopeBranchId = await resolveBranchReadScope(user, requested);
  return { user, actor: bankActor(user, scopeBranchId), scopeBranchId };
}

/** مطابقة/استيراد/إقرار الكشوف: صلاحية مستقلة لا تُمنح بـ accounting.view وحدها. */
export async function requireBankReconciler() {
  const user = await requireAuth(["ADMIN", "ACCOUNTANT"], { capability: "accounting.reconcile" });
  const scopeBranchId = await resolveBranchReadScope(user);
  if (!user.branchId) throw new Error("BANK_STATEMENT_BRANCH_REQUIRED");
  return { user, actor: bankActor(user, scopeBranchId), scopeBranchId };
}

export function bankActor(
  user: SessionUser,
  scopeBranchId?: string | null,
  expectedStatementId?: string,
): BankActor {
  return {
    id: user.id,
    tenantId: user.tenantId,
    branchId: user.branchId,
    isPlatformAdmin: user.isPlatformAdmin,
    scopeBranchId,
    expectedStatementId,
  };
}
