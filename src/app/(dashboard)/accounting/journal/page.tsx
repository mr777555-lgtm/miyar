"use client";

import { useEffect, useState } from "react";

type Account = { id: string; code: string; nameAr: string | null; name: string };
type Line = { accountId: string; debit: string; credit: string };
type Entry = {
  id: string; entryNumber: string; date: string; description: string | null;
  lines: Array<Line & { account: Account }>;
};

export default function JournalPage() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState("");
  const [lines, setLines] = useState<Line[]>([
    { accountId: "", debit: "", credit: "" },
    { accountId: "", debit: "", credit: "" },
  ]);
  const [error, setError] = useState("");

  async function load() {
    const [a, e] = await Promise.all([
      fetch("/api/accounting/accounts").then((r) => r.json()),
      fetch("/api/accounting/journal").then((r) => r.json()),
    ]);
    setAccounts(a.accounts ?? []);
    setEntries(e.entries ?? []);
  }
  useEffect(() => { load(); }, []);

  const debit = lines.reduce((s, l) => s + Number(l.debit || 0), 0);
  const credit = lines.reduce((s, l) => s + Number(l.credit || 0), 0);

  function updateLine(index: number, patch: Partial<Line>) {
    setLines((prev) => prev.map((l, i) => i === index ? { ...l, ...patch } : l));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/accounting/journal", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        date, description,
        lines: lines.map((l) => ({
          accountId: l.accountId,
          debit: Number(l.debit || 0),
          credit: Number(l.credit || 0),
        })),
      }),
    });
    if (!res.ok) {
      setError((await res.json()).error ?? "تعذّر حفظ القيد");
      return;
    }
    setError("");
    setDescription("");
    setLines([
      { accountId: "", debit: "", credit: "" },
      { accountId: "", debit: "", credit: "" },
    ]);
    load();
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">القيود اليومية</h1>

      <form onSubmit={save} className="card space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <input className="input" placeholder="الوصف" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="space-y-2">
          {lines.map((line, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-3">
              <select className="input" value={line.accountId} onChange={(e) => updateLine(i, { accountId: e.target.value })} required>
                <option value="">اختر الحساب</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} — {a.nameAr ?? a.name}</option>)}
              </select>
              <input className="input" type="number" step="0.01" placeholder="مدين" value={line.debit} onChange={(e) => updateLine(i, { debit: e.target.value, credit: "" })} />
              <input className="input" type="number" step="0.01" placeholder="دائن" value={line.credit} onChange={(e) => updateLine(i, { credit: e.target.value, debit: "" })} />
            </div>
          ))}
        </div>
        <button type="button" className="btn border" onClick={() => setLines([...lines, { accountId: "", debit: "", credit: "" }])}>+ سطر</button>
        <div className="flex items-center gap-4 text-sm">
          <span>المدين: <b>{debit.toFixed(2)}</b></span>
          <span>الدائن: <b>{credit.toFixed(2)}</b></span>
          <span className={Math.abs(debit - credit) < 0.01 ? "text-brand-700" : "text-red-600"}>
            {Math.abs(debit - credit) < 0.01 ? "✔ متوازن" : "✖ غير متوازن"}
          </span>
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className="btn-primary">حفظ القيد</button>
      </form>

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b text-right text-slate-500">
            <tr><th className="p-2">الرقم</th><th className="p-2">التاريخ</th><th className="p-2">الوصف</th><th className="p-2">السطور</th></tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.id} className="border-b last:border-0">
                <td className="p-2 font-mono" dir="ltr">{entry.entryNumber}</td>
                <td className="p-2">{entry.date.slice(0, 10)}</td>
                <td className="p-2">{entry.description ?? "—"}</td>
                <td className="p-2 text-slate-500">{entry.lines.length}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
