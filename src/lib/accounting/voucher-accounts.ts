import type { VoucherAccountKind } from "@prisma/client";

type AccountLabel = { code: string; name?: string | null; nameAr?: string | null };

/**
 * تصنيف الحساب المالي للسند إلى صندوق نقدي / حساب بنكي.
 * الحساب العام «1100 النقدية والبنوك» يظهر في التصنيفين معاً، وهذا مقصود.
 */
export function accountKinds(account: AccountLabel): VoucherAccountKind[] {
  const text = `${account.code} ${account.name ?? ""} ${account.nameAr ?? ""}`.toLowerCase();
  const cash =
    /نقد|صندوق|خزنة|cash|petty/.test(text) || /^110[01]/.test(account.code.trim());
  const bank =
    /بنك|بنوك|حساب جار|bank|current/.test(text) || /^112/.test(account.code.trim());

  const kinds: VoucherAccountKind[] = [];
  if (cash) kinds.push("CASH");
  if (bank) kinds.push("BANK");
  return kinds;
}

export function matchesAccountKind(account: AccountLabel, kind: VoucherAccountKind): boolean {
  return accountKinds(account).includes(kind);
}

export function accountKindLabel(kind: VoucherAccountKind): string {
  return kind === "CASH" ? "صندوق نقدي" : "حساب بنكي";
}
