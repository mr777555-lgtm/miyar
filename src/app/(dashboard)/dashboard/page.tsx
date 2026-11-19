import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { formatCurrency } from "@/lib/utils";
import { PageHeading, StatTile } from "@/components/ui/Primitives";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await requireAuth();
  const [aggregates, count, products, lowStock] = await Promise.all([
    prisma.invoice.aggregate({
      where: { tenantId: user.tenantId, status: { in: ["ISSUED", "REPORTED", "CLEARED"] } },
      _sum: { totalIncludingVat: true, vatAmount: true, totalExcludingVat: true },
    }),
    prisma.invoice.count({ where: { tenantId: user.tenantId } }),
    prisma.product.count({ where: { tenantId: user.tenantId, isActive: true } }),
    prisma.stock.count({
      where: {
        tenantId: user.tenantId,
        product: { trackStock: true, reorderLevel: { gt: 0 } },
      },
    }),
  ]);

  const cards = [
    { label: "إجمالي المبيعات", value: formatCurrency(Number(aggregates._sum.totalIncludingVat ?? 0)) },
    { label: "ضريبة القيمة المضافة", value: formatCurrency(Number(aggregates._sum.vatAmount ?? 0)) },
    { label: "عدد الفواتير", value: String(count) },
    { label: "المنتجات النشطة", value: String(products) },
  ];

  return (
    <div className="space-y-6">
      <PageHeading title="لوحة التحكم" subtitle="نظرة فورية على المبيعات والضرائب" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card, i) => (
          <StatTile key={card.label} label={card.label} value={card.value} accent={i === 0} />
        ))}
      </div>
      <div className="card">
        <p className="rule-label">حالة النظام / SYSTEM STATUS</p>
        <div className="flex items-start gap-3">
          <span className="mt-1.5 h-2 w-2 shrink-0 bg-emerald-500 shadow-[0_0_8px_#10b981]" />
          <p className="text-sm leading-relaxed text-ink-600">
            النظام جاهز. أصناف تحت المراقبة: {lowStock}. استخدم شاشة نقاط البيع لإنشاء أول فاتورة متوافقة مع ZATCA.
          </p>
        </div>
      </div>
    </div>
  );
}
