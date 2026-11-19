import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const typeLabel: Record<string, string> = {
  ASSET: "أصول", LIABILITY: "التزامات", EQUITY: "حقوق ملكية",
  REVENUE: "إيرادات", EXPENSE: "مصروفات",
};

export default async function AccountsPage() {
  const user = await requireAuth(["ADMIN", "ACCOUNTANT"]);
  const accounts = await prisma.account.findMany({
    where: { tenantId: user.tenantId },
    orderBy: { code: "asc" },
    select: { id: true, code: true, nameAr: true, name: true, type: true, nature: true, parentId: true, isSystem: true },
  });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">شجرة الحسابات</h1>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b text-right text-slate-500">
            <tr><th className="p-2">الرمز</th><th className="p-2">اسم الحساب</th><th className="p-2">النوع</th><th className="p-2">الطبيعة</th><th className="p-2">نظامي</th></tr>
          </thead>
          <tbody>
            {accounts.map((a) => (
              <tr key={a.id} className="border-b last:border-0">
                <td className="p-2 font-mono" dir="ltr">{a.code}</td>
                <td className="p-2 font-medium" style={{ paddingInlineStart: `${a.parentId ? 32 : 8}px` }}>
                  {a.nameAr ?? a.name}
                </td>
                <td className="p-2">{typeLabel[a.type] ?? a.type}</td>
                <td className="p-2">{a.nature === "DEBIT" ? "مدين" : "دائن"}</td>
                <td className="p-2">{a.isSystem ? "✅" : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
