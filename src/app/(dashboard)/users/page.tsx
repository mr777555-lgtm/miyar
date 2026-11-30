"use client";

import { useCallback, useEffect, useState } from "react";
import { Pager } from "@/components/ui/Pager";
import { ROLE_LABELS } from "@/lib/roles";

type UserRow = {
  id: string;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  isPlatformAdmin: boolean;
  lastLoginAt: string | null;
  tenant: { id: string; nameAr: string | null; name: string; vatNumber: string };
};

const empty = { tenantId: "", name: "", email: "", role: "CASHIER", password: "" };

export default function UsersPage() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [tenants, setTenants] = useState<Array<{ id: string; nameAr: string | null; name: string }>>([]);
  const [form, setForm] = useState(empty);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (target = page) => {
    const [usersRes, tenantsRes] = await Promise.all([
      fetch(`/api/users?page=${target}&limit=200`),
      fetch("/api/tenants"),
    ]);
    const usersData = await usersRes.json();
    const tenantsData = await tenantsRes.json();
    if (!usersRes.ok) {
      setError(usersData.error ?? "تعذّر تحميل المستخدمين");
      return;
    }
    setUsers(usersData.users ?? []);
    setTotalPages(usersData.pagination?.totalPages ?? 1);
    setTenants(tenantsData.tenants ?? []);
    setForm((current) => ({ ...current, tenantId: current.tenantId || tenantsData.tenants?.[0]?.id || "" }));
  }, [page]);

  useEffect(() => {
    void load(page);
  }, [load, page]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    setNewPassword("");
    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...form, password: form.password || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "تعذّر إنشاء المستخدم");
      setNewPassword(data.password ?? "");
      setMessage(`تم إنشاء ${data.user.email} — انسخ كلمة المرور الظاهرة أدناه الآن.`);
      setForm({ ...empty, tenantId: form.tenantId });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر إنشاء المستخدم");
    } finally {
      setBusy(false);
    }
  }

  async function change(row: UserRow, patch: { role?: string; isActive?: boolean }) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/users", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: row.id, ...patch }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "تعذّر تعديل الصلاحية");
      setMessage("تم حفظ الصلاحية ✅");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر تعديل الصلاحية");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">المستخدمون والأدوار</h1>
          <p className="mt-1 text-sm text-slate-500">
            أنت المتحكم الوحيد: أنت من يحدد أدوار المستخدمين وتفعيلهم. صلاحية المتحكم نفسها لا تُمنح أو تُسحب من هذه الشاشة.
          </p>
        </div>
        <a className="btn-soft !py-1.5 !text-[11px]" href="/permissions">
          ضبط مصفوفة الصلاحيات
        </a>
      </div>

      {message && <p className="rounded border border-link-300 bg-link-50 p-3 text-sm text-link-800">{message}</p>}
      {error && <p className="rounded border border-danger-300 bg-danger-50 p-3 text-sm text-danger-700">{error}</p>}
      {newPassword && (
        <p className="rounded border border-warning-300 bg-warning-50 p-3 font-mono text-xs text-warning-900" dir="ltr">
          ONE-TIME PASSWORD: {newPassword}
        </p>
      )}

      <section className="card overflow-x-auto">
        <h2 className="font-semibold">المستخدمون</h2>
        <table className="mt-4 w-full border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-300 text-right">
              <th className="p-2">الاسم</th><th className="p-2">البريد</th><th className="p-2">الشركة</th>
              <th className="p-2">الدور</th><th className="p-2">الحالة</th>
            </tr>
          </thead>
          <tbody>
            {users.map((row) => (
              <tr key={row.id} className="border-b border-slate-100">
                <td className="p-2 font-bold">{row.name}</td>
                <td className="p-2 font-mono" dir="ltr">{row.email}</td>
                <td className="p-2">{row.tenant.nameAr ?? row.tenant.name}</td>
                <td className="p-2">
                  {row.isPlatformAdmin ? (
                    <span className="font-bold text-link-700">متحكم المنصة</span>
                  ) : (
                    <select
                      className="input !py-1 !text-xs"
                      value={row.role}
                      disabled={busy}
                      onChange={(e) => void change(row, { role: e.target.value })}
                    >
                      {Object.entries(ROLE_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  )}
                </td>
                <td className="p-2">
                  {row.isPlatformAdmin ? (
                    <span className="text-link-700">دائماً نشط</span>
                  ) : (
                    <button
                      type="button"
                      className="btn-soft !py-1 !text-[11px]"
                      disabled={busy}
                      onClick={() => void change(row, { isActive: !row.isActive })}
                    >
                      {row.isActive ? "إيقاف" : "تفعيل"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <Pager page={page} totalPages={totalPages} onChange={setPage} />
      </section>

      <section className="card">
        <h2 className="font-semibold">إضافة مستخدم</h2>
        <form onSubmit={create} className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs font-bold">
            <span>الشركة</span>
            <select className="input" value={form.tenantId} onChange={(e) => setForm({ ...form, tenantId: e.target.value })} required>
              <option value="">اختر شركة</option>
              {tenants.map((tenant) => (
                <option key={tenant.id} value={tenant.id}>{tenant.nameAr ?? tenant.name}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs font-bold">
            <span>الاسم</span>
            <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          </label>
          <label className="space-y-1 text-xs font-bold">
            <span>البريد الإلكتروني</span>
            <input className="input" dir="ltr" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          </label>
          <label className="space-y-1 text-xs font-bold">
            <span>الدور</span>
            <select className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              {Object.entries(ROLE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-xs font-bold">
            <span>كلمة المرور (اتركها فارغة لتوليد كلمة قوية)</span>
            <input className="input" dir="ltr" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </label>
          <div className="flex items-end">
            <button className="btn-primary" disabled={busy}>إضافة المستخدم</button>
          </div>
        </form>
      </section>
    </div>
  );
}
