"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { roleLabel } from "@/lib/roles";
import { formatDateTimeAr } from "@/lib/utils";

type CapabilityDef = { key: string; label: string; group: string };
type RoleMatrix = {
  role: string;
  capabilities: Record<string, boolean>;
  baseCapabilities: Record<string, boolean>;
  branchCapabilities: Record<string, boolean> | null;
  customized: boolean;
  updatedAt: string | null;
};
type Branch = { id: string; name: string; nameAr: string | null; code: string; deviceName: string | null };
type MatrixData = {
  tenant: { id: string; nameAr: string | null; name: string; vatNumber: string };
  scope: "tenant" | "branch";
  branch: Branch | null;
  branches: Branch[];
  definitions: CapabilityDef[];
  roles: RoleMatrix[];
  note: string;
};

export default function PermissionsPage() {
  const [tenants, setTenants] = useState<Array<{ id: string; nameAr: string | null; name: string }>>([]);
  const [tenantId, setTenantId] = useState("");
  const [branchId, setBranchId] = useState("");
  const [data, setData] = useState<MatrixData | null>(null);
  const [activeRole, setActiveRole] = useState("ADMIN");
  const activeRoleRef = useRef(activeRole);
  const [draft, setDraft] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/tenants")
      .then((r) => r.json())
      .then((payload) => {
        const list = payload.tenants ?? [];
        setTenants(list);
        const requested = new URLSearchParams(window.location.search).get("tenantId") ?? "";
        const selected = list.some((t: { id: string }) => t.id === requested)
          ? requested
          : (list[0]?.id ?? "");
        setTenantId(selected);
      })
      .catch(() => setError("تعذّر تحميل الشركات"));
  }, []);

  // تغيير الدور لا يُعيد جلب المصفوفة ولا يستبدل المربعات التي بدأ المستخدم بتعديلها؛
  // البيانات الكاملة محفوظة في data، ويكفي تحديث draft من نسخة الدور محلياً.
  const load = useCallback(async (id: string, scopedBranchId: string) => {
    if (!id) return;
    const query = new URLSearchParams({ tenantId: id });
    if (scopedBranchId) query.set("branchId", scopedBranchId);
    const res = await fetch(`/api/permissions?${query.toString()}`);
    const payload = await res.json();
    if (!res.ok) {
      setError(payload.error ?? "تعذّر تحميل المصفوفة");
      return;
    }
    setData(payload as MatrixData);
    const role = (payload as MatrixData).roles.find((r) => r.role === activeRoleRef.current);
    setDraft(role?.capabilities ?? {});
  }, []);

  useEffect(() => {
    void load(tenantId, branchId);
  }, [tenantId, branchId, load]);

  function selectRole(role: string) {
    activeRoleRef.current = role;
    setActiveRole(role);
    const found = data?.roles.find((item) => item.role === role);
    setDraft(found?.capabilities ?? {});
    setMessage("");
    setError("");
  }

  async function save() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/permissions", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tenantId, role: activeRole, capabilities: draft, branchId: branchId || undefined }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error ?? "تعذّر الحفظ");
      setMessage(branchId ? "تم حفظ قيود الفرع — التغيير سارٍ الآن ✅" : "تم حفظ المصفوفة — التغيير سارٍ الآن على واجهات API ✅");
      await load(tenantId, branchId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر الحفظ");
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/permissions", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tenantId, role: activeRole, branchId: branchId || undefined }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error ?? "تعذّر الإعادة");
      setDraft(payload.capabilities ?? {});
      setMessage(branchId ? "تمت إعادة قيود الفرع لمصفوفة الشركة" : "تمت إعادة الدور إلى القيم الافتراضية");
      await load(tenantId, branchId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر الإعادة");
    } finally {
      setBusy(false);
    }
  }

  const groups = Array.from(new Set(data?.definitions.map((item) => item.group) ?? []));
  const current = data?.roles.find((item) => item.role === activeRole);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">مصفوفة الصلاحيات</h1>
        <p className="mt-1 text-sm leading-relaxed text-slate-500">
          أنت المتحكم الوحيد: تحدِّد هنا ما يستطيع كل دور فعله داخل كل شركة، ويمكنك تضييقه أكثر
          على مستوى فرع/جهاز EGS. قيود الفرع تتقاطع مع مصفوفة الشركة ولا تمنح صلاحية جديدة.
          التغيير يُطبَّق فوراً على واجهات API، وأنت وحدك معفى منه.
        </p>
      </div>

      <div className="card flex flex-wrap items-end gap-3">
        <label className="min-w-56 space-y-1 text-xs font-bold">
          <span>الشركة</span>
          <select
            className="input"
            value={tenantId}
            onChange={(e) => {
              setTenantId(e.target.value);
              setBranchId("");
              setMessage("");
            }}
          >
            {tenants.map((tenant) => (
              <option key={tenant.id} value={tenant.id}>
                {tenant.nameAr ?? tenant.name}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-64 space-y-1 text-xs font-bold">
          <span>النطاق</span>
          <select
            className="input"
            value={branchId}
            onChange={(e) => {
              setBranchId(e.target.value);
              setMessage("");
              setError("");
            }}
          >
            <option value="">كل الفروع — مصفوفة الشركة</option>
            {(data?.branches ?? []).map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.nameAr ?? branch.name} · {branch.code}
                {branch.deviceName ? ` (${branch.deviceName})` : ""}
              </option>
            ))}
          </select>
        </label>
        {data && (
          <p className="font-mono text-[11px] text-slate-500" dir="ltr">
            {data.tenant.vatNumber}
          </p>
        )}
      </div>

      {message && <p className="rounded border border-link-300 bg-link-50 p-3 text-sm text-link-800">{message}</p>}
      {error && <p className="rounded border border-danger-300 bg-danger-50 p-3 text-sm text-danger-700">{error}</p>}

      {data && (
        <>
          <div className="flex flex-wrap gap-2">
            {data.roles.map((role) => (
              <button
                key={role.role}
                type="button"
                onClick={() => selectRole(role.role)}
                className={activeRole === role.role ? "btn-primary" : "btn-soft"}
              >
                {roleLabel(role.role)}
                {role.customized && <span className="ms-2 text-[10px]">• مخصّصة</span>}
              </button>
            ))}
          </div>

          <section className="card space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <h2 className="font-semibold">{roleLabel(activeRole)}</h2>
                <p className="mt-1 text-[11px] text-slate-500">
                  {current?.customized
                    ? `مخصّصة — آخر تعديل ${current.updatedAt ? formatDateTimeAr(current.updatedAt) : "—"}`
                    : branchId ? "لا قيود فرعية — تُستخدم مصفوفة الشركة" : "القيم الافتراضية (لم تضبطها بعد)"}
                </p>
              </div>
              <div className="flex gap-2">
                <button type="button" className="btn-soft !py-1.5 !text-[11px]" onClick={() => void reset()} disabled={busy}>
                  {branchId ? "إلغاء قيود الفرع" : "إعادة للافتراضي"}
                </button>
                <button type="button" className="btn-primary !py-1.5 !text-[11px]" onClick={() => void save()} disabled={busy}>
                  {busy ? "جارٍ الحفظ…" : "حفظ المصفوفة"}
                </button>
              </div>
            </div>

            {groups.map((group) => (
              <div key={group}>
                <h3 className="eyebrow mb-2 !text-link-700">{group}</h3>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {data.definitions
                    .filter((item) => item.group === group)
                    .map((item) => (
                      <label
                        key={item.key}
                        className="flex cursor-pointer items-center justify-between gap-3 border border-slate-200 p-3 text-xs hover:border-link-300"
                      >
                        <span className="font-bold">{item.label}</span>
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-brand-600"
                          checked={draft[item.key] === true}
                          disabled={data.scope === "branch" && current?.baseCapabilities?.[item.key] !== true}
                          title={data.scope === "branch" && current?.baseCapabilities?.[item.key] !== true
                            ? "ممنوعة في مصفوفة الشركة — لا يمكن للفرع منحها"
                            : undefined}
                          onChange={(e) => setDraft({ ...draft, [item.key]: e.target.checked })}
                        />
                      </label>
                    ))}
                </div>
              </div>
            ))}
          </section>

          <p className="rounded border border-warning-300 bg-warning-50 p-3 text-xs leading-relaxed text-warning-900">
            {data.note} صلاحية «مكتب التصميم» تتحكم في ظهور الرابط فقط؛ أداة الضخ تعمل في تطبيق منفصل،
            لذا لا تُعدّ رقابة مالية.
          </p>
        </>
      )}
    </div>
  );
}
