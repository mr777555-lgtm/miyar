import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { formatCurrency, formatDateAr } from "@/lib/utils";
import { AnalyticsPanel } from "@/components/reports/AnalyticsPanel";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  const user = await requireAuth(["ADMIN", "ACCOUNTANT"]);
  const [daily, topLines] = await Promise.all([
    prisma.invoice.groupBy({
      by: ["issueDate"],
      where: { tenantId: user.tenantId, status: { in: ["ISSUED", "REPORTED", "CLEARED"] } },
      _sum: { totalIncludingVat: true },
      orderBy: { issueDate: "asc" },
      take: 10,
    }),
    prisma.invoiceLine.groupBy({
      by: ["productId"],
      where: {
        productId: { not: null },
        invoice: { tenantId: user.tenantId, status: { in: ["ISSUED", "REPORTED", "CLEARED"] } },
      },
      _sum: { quantity: true, lineTotal: true },
      orderBy: { _sum: { lineTotal: "desc" } },
      take: 5,
    }),
  ]);
  const productIds = [...new Set(topLines.map((line) => line.productId).filter((id): id is string => Boolean(id)))];
  const products = productIds.length
    ? await prisma.product.findMany({
        where: { tenantId: user.tenantId, id: { in: productIds } },
        select: { id: true, name: true, nameAr: true },
        take: productIds.length,
      })
    : [];

  const productNames = new Map(products.map((p) => [p.id, p.nameAr ?? p.name]));
  const maxDaily = Math.max(1, ...daily.map((d) => Number(d._sum.totalIncludingVat ?? 0)));

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">التقارير</h1>

      <AnalyticsPanel />

      <div className="card">
        <h2 className="mb-4 font-semibold">المبيعات اليومية</h2>
        {daily.length === 0 && <p className="text-sm text-slate-400">لا توجد بيانات بعد</p>}
        <div className="space-y-3">
          {daily.map((d) => {
            const value = Number(d._sum.totalIncludingVat ?? 0);
            return (
              <div key={d.issueDate.toISOString()} className="flex items-center gap-3 text-sm">
                <span className="w-28 text-slate-500">{formatDateAr(d.issueDate)}</span>
                <div className="h-3 flex-1 rounded-full bg-slate-100">
                  <div className="h-3 rounded-full bg-brand-500" style={{ width: `${(value / maxDaily) * 100}%` }} />
                </div>
                <span className="w-28 text-left font-semibold">{formatCurrency(value)}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="card overflow-x-auto">
        <h2 className="mb-4 font-semibold">الأصناف الأكثر مبيعًا</h2>
        <table className="w-full text-sm">
          <thead className="border-b text-right text-slate-500">
            <tr><th className="p-2">الصنف</th><th className="p-2">الكمية</th><th className="p-2">القيمة</th></tr>
          </thead>
          <tbody>
            {topLines.map((line) => (
              <tr key={line.productId ?? ""} className="border-b last:border-0">
                <td className="p-2">{productNames.get(line.productId ?? "") ?? "—"}</td>
                <td className="p-2">{Number(line._sum.quantity ?? 0)}</td>
                <td className="p-2 text-brand-700">{formatCurrency(Number(line._sum.lineTotal ?? 0))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
