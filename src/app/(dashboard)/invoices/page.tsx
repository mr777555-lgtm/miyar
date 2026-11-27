import Link from "next/link";
import { PageHeading, StatTile, StatusPill, EmptyState } from "@/components/ui/Primitives";
import { resolveBranchReadScope } from "@/lib/branch-scope";
import { invoiceStatusLabel, statusToneOf } from "@/lib/document-view";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { formatCurrency, formatDateAr } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function InvoicesPage() {
  const user = await requireAuth();
  const branchId = await resolveBranchReadScope(user);
  const invoices = await prisma.invoice.findMany({
    where: { tenantId: user.tenantId, ...(branchId ? { branchId } : {}) },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true, invoiceNumber: true, type: true, status: true,
      issueDate: true, totalIncludingVat: true, vatAmount: true,
      customer: { select: { name: true, nameAr: true } },
    },
  });

  const sum = invoices.reduce((s, i) => s + Number(i.totalIncludingVat), 0);
  const vat = invoices.reduce((s, i) => s + Number(i.vatAmount), 0);

  return (
    <div className="space-y-6">
      <PageHeading
        title="الفواتير"
        subtitle="فواتير ZATCA المصدرة — مبسطة B2C وضريبية B2B مع QR وسلسلة التجزئة."
        action={<Link className="btn-primary" href="/pos">فاتورة جديدة من POS</Link>}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="عدد الفواتير" value={invoices.length} />
        <StatTile label="إجمالي المبيعات" value={formatCurrency(sum)} accent />
        <StatTile label="ضريبة القيمة المضافة" value={formatCurrency(vat)} />
        <StatTile label="فواتير B2B" value={invoices.filter((i) => i.type.startsWith("STANDARD")).length} />
      </div>

      <section className="card overflow-x-auto !p-0">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="border-b bg-slate-50 text-[11px] font-bold text-slate-500">
            <tr>
              <th className="p-3 text-right">الرقم</th>
              <th className="p-3 text-right">التاريخ</th>
              <th className="p-3 text-right">العميل</th>
              <th className="p-3 text-right">النوع</th>
              <th className="p-3 text-right">الحالة</th>
              <th className="p-3 text-left">الضريبة</th>
              <th className="p-3 text-left">الإجمالي</th>
              <th className="p-3 text-left">إجراءات</th>
            </tr>
          </thead>
          <tbody>
            {invoices.map((inv) => (
              <tr key={inv.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60">
                <td className="p-3 font-mono font-bold text-slate-800" dir="ltr">{inv.invoiceNumber}</td>
                <td className="p-3 text-slate-500">{formatDateAr(inv.issueDate)}</td>
                <td className="p-3 font-semibold">{inv.customer?.nameAr ?? inv.customer?.name ?? "عميل نقدي"}</td>
                <td className="p-3 text-slate-600">{inv.type.startsWith("STANDARD") ? "ضريبية B2B" : "مبسطة B2C"}</td>
                <td className="p-3">
                  <StatusPill label={invoiceStatusLabel[inv.status as keyof typeof invoiceStatusLabel] ?? inv.status} tone={statusToneOf(inv.status)} />
                </td>
                <td className="p-3 text-left text-slate-600" dir="ltr">{formatCurrency(Number(inv.vatAmount))}</td>
                <td className="p-3 text-left font-extrabold text-brand-700" dir="ltr">{formatCurrency(Number(inv.totalIncludingVat))}</td>
                <td className="p-3 text-left">
                  <div className="flex flex-wrap justify-end gap-2 text-[11px] font-bold">
                    <Link className="rounded-md bg-brand-50 px-2 py-1 text-brand-700 hover:bg-brand-100" href={`/invoices/${inv.id}/print`}>طباعة</Link>
                    <a className="rounded-md bg-slate-100 px-2 py-1 text-slate-600 hover:bg-slate-200" href={`/api/invoices/${inv.id}/xml`}>XML</a>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {invoices.length === 0 && (
          <EmptyState title="لا توجد فواتير بعد" hint="أصدر فاتورة من شاشة POS، أو حوّل أمر بيع مؤكد إلى فاتورة ضريبية للعميل B2B." />
        )}
      </section>
    </div>
  );
}
