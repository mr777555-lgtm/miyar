import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { resolveCapabilities } from "@/lib/capabilities";
import { formatCurrency } from "@/lib/utils";
import { getPumpHealth, getPumpRuns } from "@/lib/pump-runs";
import { PageHeading, StatTile } from "@/components/ui/Primitives";
import { FeedbackCard } from "@/components/feedback/FeedbackCard";

export const dynamic = "force-dynamic";

const SECTION_LABELS: Record<string, string> = {
  submersible: "غاطس الآبار",
  booster: "بوستر المباني",
  fire: "مكافحة الحريق",
  pipe: "الماسورة",
  electrical: "الكيبل والحماية",
  generator: "المولد",
  solar: "الطاقة الشمسية",
  tank: "الخزان",
  desalination: "محطات التحلية",
  starting: "طرق التشغيل",
  panel: "تصميم اللوحات",
  sld: "مخطط أحادي الخط",
  refs: "المعايير والمراجع",
};

export default async function DashboardPage() {
  const user = await requireAuth();
  const tenantId = user.activeTenantId ?? user.tenantId;
  const capabilities = user.isPlatformAdmin
    ? null
    : await resolveCapabilities(user.tenantId, user.role);
  const canUsePump = user.isPlatformAdmin || capabilities?.["pump.use"] === true;

  const [aggregates, invoices, products, lowStock, quotations, salesOrders, vouchers, reported] = await Promise.all([
    prisma.invoice.aggregate({
      where: { tenantId, status: { in: ["ISSUED", "REPORTED", "CLEARED"] } },
      _sum: { totalIncludingVat: true, vatAmount: true, totalExcludingVat: true },
    }),
    prisma.invoice.count({ where: { tenantId } }),
    prisma.product.count({ where: { tenantId, isActive: true } }),
    prisma.stock.count({ where: { tenantId, product: { trackStock: true, reorderLevel: { gt: 0 } } } }),
    prisma.quotation.count({ where: { tenantId } }),
    prisma.salesOrder.count({ where: { tenantId } }),
    prisma.voucher.count({ where: { tenantId } }),
    prisma.invoice.count({ where: { tenantId, status: { in: ["REPORTED", "CLEARED"] } } }),
  ]);

  const [pumpReady, runs] = canUsePump
    ? await Promise.all([getPumpHealth(), getPumpRuns(tenantId)])
    : [null, []];

  const cards = [
    { label: "إجمالي المبيعات", value: formatCurrency(Number(aggregates._sum.totalIncludingVat ?? 0)) },
    { label: "ضريبة القيمة المضافة", value: formatCurrency(Number(aggregates._sum.vatAmount ?? 0)) },
    { label: "الفواتير", value: String(invoices) },
    { label: "عروض الأسعار", value: String(quotations) },
    { label: "أوامر البيع", value: String(salesOrders) },
    { label: "سندات القبض/الصرف", value: String(vouchers) },
    { label: "المنتجات النشطة", value: String(products) },
    { label: "أصناف تحت المراقبة", value: String(lowStock) },
  ];

  const bySection: Record<string, number> = {};
  for (const run of runs) bySection[run.section] = (bySection[run.section] ?? 0) + 1;
  const topSections = Object.entries(bySection).sort((a, b) => b[1] - a[1]).slice(0, 6);

  return (
    <div className="space-y-6">
      <PageHeading
        title="لوحة التحكم"
        subtitle="مؤشرات المبيعات والمحاسبة ومكتب التصميم في صفحة واحدة"
        action={
          <Link href="/pump-sizing" className="btn-soft">
            فتح مكتب التصميم ←
          </Link>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card, index) => (
          <StatTile key={card.label} label={card.label} value={card.value} accent={index === 0} />
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card">
          <p className="rule-label">حالة النظام / SYSTEM STATUS</p>
          <div className="flex items-start gap-3">
            <span className="mt-1.5 h-2 w-2 shrink-0 bg-success-500 shadow-[0_0_8px_#10b981]" />
            <p className="text-sm leading-relaxed text-ink-600">
              النظام يعمل محلياً. {reported} فاتورة أُبلغ عنها أو خُلّصت من أصل {invoices}.
              الأرقام محسوبة على الشركة النشطة فقط.
            </p>
          </div>
          <div className="mt-4 grid gap-2 border-t border-ink-900/10 pt-4 text-xs text-ink-600 sm:grid-cols-2">
            <p>صافي قبل الضريبة: <span className="font-bold" dir="ltr">{formatCurrency(Number(aggregates._sum.totalExcludingVat ?? 0))}</span></p>
            <p>الإجمالي شامل الضريبة: <span className="font-bold" dir="ltr">{formatCurrency(Number(aggregates._sum.totalIncludingVat ?? 0))}</span></p>
          </div>
          <p className="mt-4 text-[11px] font-bold text-brass-700">جاهزية للاختبار — غير معتمد رسمياً من ZATCA</p>
        </section>

        <FeedbackCard />

        {canUsePump && (
          <section className="card">
            <p className="rule-label">مكتب التصميم / ENGINEERING DESK</p>
            <div className="flex items-center gap-2">
              <span className={`h-2 w-2 shrink-0 ${pumpReady ? "bg-success-500" : "bg-danger-500"}`} />
              <p className="text-sm font-bold text-ink-800">
                {pumpReady ? "خدمة التصميم متاحة داخل مِعْيار" : "خدمة التصميم متوقفة — شغّل scripts\\start-miyaar.cmd"}
              </p>
            </div>
            <div className="mt-4 border-t border-ink-900/10 pt-4">
              <p className="eyebrow mb-2">أكثر الأقسام استخداماً</p>
              {topSections.length === 0 ? (
                <p className="text-xs text-ink-400">لا توجد عمليات تصميم مسجّلة بعد لهذه الشركة.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {topSections.map(([section, count]) => (
                    <Link
                      key={section}
                      href={`/pump-sizing?section=${encodeURIComponent(section)}`}
                      className="border border-ink-900/10 bg-paper-50 px-2.5 py-1 text-[11px] font-bold text-ink-700 hover:border-brass-400"
                    >
                      {SECTION_LABELS[section] ?? section} · {count}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}
      </div>

      {canUsePump && runs.length > 0 && (
        <section className="card">
          <p className="rule-label">آخر التقارير الهندسية / RECENT DESIGNS</p>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-ink-900/10 text-ink-500">
                <tr>
                  <th className="p-2">القسم</th>
                  <th className="p-2">رقم العرض</th>
                  <th className="p-2">العميل</th>
                  <th className="p-2">التاريخ</th>
                  <th className="p-2">أهم نتيجة</th>
                </tr>
              </thead>
              <tbody>
                {runs.slice(0, 8).map((run, index) => (
                  <tr key={`${run.quoteNo}-${run.at}-${index}`} className="border-b border-ink-900/5">
                    <td className="p-2 font-bold">{SECTION_LABELS[run.section] ?? run.section}</td>
                    <td className="p-2 font-mono" dir="ltr">{run.quoteNo || "—"}</td>
                    <td className="p-2">{run.client || "—"}</td>
                    <td className="p-2 font-mono" dir="ltr">{run.at ? run.at.slice(0, 16).replace("T", " ") : "—"}</td>
                    <td className="p-2">{run.kpis[0] ? `${run.kpis[0].label}: ${run.kpis[0].value}` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
