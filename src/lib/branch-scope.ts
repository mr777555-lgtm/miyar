import { hasCapability } from "./capabilities";
import type { SessionUser } from "./rbac";
import { assertOwned } from "./tenant";

/**
 * نطاق القراءة على مستوى الفرع.
 * `branches.viewAll` صلاحية في مصفوفة (الشركة، الدور) وتتقاطع مع قيود (الفرع، الدور)،
 * لذلك لا يمكن لقيود الفرع أن توسّع النطاق، والمتحكم وحده يضبطها.
 */
export type BranchScopeDecision =
  | { allowed: true; branchId?: string }
  | { allowed: false };

export function branchScopeDecision(
  viewAll: boolean,
  userBranchId: string | null | undefined,
  requestedBranchId?: string | null,
): BranchScopeDecision {
  if (requestedBranchId) {
    if (viewAll) return { allowed: true, branchId: requestedBranchId };
    return requestedBranchId === userBranchId && Boolean(userBranchId)
      ? { allowed: true, branchId: requestedBranchId }
      : { allowed: false };
  }
  if (viewAll) return { allowed: true };
  return userBranchId ? { allowed: true, branchId: userBranchId } : { allowed: false };
}

export async function canViewAllBranches(user: SessionUser): Promise<boolean> {
  if (user.isPlatformAdmin) return true;
  return hasCapability(user.tenantId, user.role, "branches.viewAll", user.branchId);
}

/**
 * يحسم الفرع المسموح قراءته: يرفض فرعاً خارج نطاق المستخدم، ويفرض فرع المستخدم
 * افتراضياً لمن لا يملك صلاحية عرض كل الفروع. `undefined` تعني بلا مرشّح (كل الفروع).
 */
export async function resolveBranchReadScope(
  user: SessionUser,
  requestedBranchId?: string | null,
): Promise<string | undefined> {
  const viewAll = await canViewAllBranches(user);
  const decision = branchScopeDecision(viewAll, user.branchId, requestedBranchId);
  if (!decision.allowed) throw new Error("BRANCH_SCOPE_DENIED");
  // حتى صاحب صلاحية العرض الكلي لا يستطيع تمرير فرع يعود لشركة أخرى.
  if (requestedBranchId) await assertOwned(user.tenantId, { branch: [requestedBranchId] });
  return decision.branchId;
}
