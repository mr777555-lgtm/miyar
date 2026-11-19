"use client";

import { useEffect, useState } from "react";

type Row = {
  accountId: string; code: string; nameAr: string | null; name: string;
  debit: number; credit: number; balance: number;
};
type Result = { rows: Row[]; totalDebit: number; totalCredit: number; balanced: boolean };

export default function TrialBalancePage() {
  const [data, setData] = useState<Result | null>(null);

  useEffect(() => {
    fetch("/api/accounting/trial-balance")
      .then((r) => r.json())
      .then(setData);
  }, []);

  if (!data) return <p>جارٍ التحميل...</p>;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">ميزان المراجعة</h1>
        <span className={`rounded-full px-3 py-1 text-sm ${data.balanced ? "bg-brand-50 text-brand-700" : "bg-red-50 text-red-700"}`}>
          {data.balanced ? "الميزان متوازن ✅" : "الميزان غير متوازن ⚠️"}
        </span>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b text-right text-slate-500">
            <tr><th className="p-2">الرمز</th><th className="p-2">الحساب</th><th className="p-2">مدين</th><th className="p-2">دائن</th><th className="p-2">الرصيد</th></tr>
          </thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.accountId} className="border-b last:border-0">
                <td className="p-2 font-mono" dir="ltr">{r.code}</td>
                <td className="p-2">{r.nameAr ?? r.name}</td>
                <td className="p-2" dir="ltr">{r.debit.toFixed(2)}</td>
                <td className="p-2" dir="ltr">{r.credit.toFixed(2)}</td>
                <td className="p-2" dir="ltr">{r.balance.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t font-bold">
            <tr><td className="p-2" colSpan={2}>الإجمالي</td><td className="p-2" dir="ltr">{data.totalDebit.toFixed(2)}</td><td className="p-2" dir="ltr">{data.totalCredit.toFixed(2)}</td><td /></tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
