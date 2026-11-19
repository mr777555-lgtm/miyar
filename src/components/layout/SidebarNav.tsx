"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { cn } from "@/lib/utils";

const groups = [
  {
    label: "رئيسية",
    links: [
      { href: "/dashboard", label: "لوحة التحكم", icon: "M3 11l9-8 9 8v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z" },
      { href: "/pos", label: "نقاط البيع", icon: "M4 5h16v11H4zM7 20h10M9 9h6M9 12h4" },
    ],
  },
  {
    label: "التصميم الهندسي",
    links: [
      { href: "/pump-sizing", label: "مكتب التصميم", icon: "M12 3v7m0 0l-4 4m4-4l4 4M5 17h14M7 17v3m10-3v3M12 3a2 2 0 100 4 2 2 0 000-4z" },
    ],
  },
  {
    label: "المبيعات",
    links: [
      { href: "/quotations", label: "عروض الأسعار", icon: "M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h4" },
      { href: "/sales-orders", label: "أوامر البيع", icon: "M6 3h12v18l-6-4-6 4zM9 8h6M9 12h6" },
      { href: "/customers", label: "العملاء", icon: "M16 20v-2a4 4 0 00-4-4H7a4 4 0 00-4 4v2M9.5 10a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM17 11l2 2 3-3" },
      { href: "/invoices", label: "الفواتير", icon: "M6 3h9l4 4v14H6zM15 3v5h4M9 13h7M9 17h5" },
    ],
  },
  {
    label: "المخزون",
    links: [
      { href: "/products", label: "المنتجات", icon: "M4 7l8-4 8 4-8 4zM4 7v10l8 4 8-4V7M12 11v10" },
      { href: "/products/import", label: "استيراد أصناف", icon: "M12 3v12m0 0l-4-4m4 4l4-4M4 17v3h16v-3" },
      { href: "/inventory", label: "المخزون", icon: "M3 7h18v13H3zM7 7V4h10v3M8 12h8" },
    ],
  },
  {
    label: "المحاسبة",
    links: [
      { href: "/accounting/accounts", label: "شجرة الحسابات", icon: "M12 4v5M5 20v-5h14v5M12 9v6M5 15h14" },
      { href: "/accounting/journal", label: "القيود", icon: "M5 4h14v16H5zM8 8h8M8 12h8M8 16h5" },
      { href: "/accounting/trial-balance", label: "ميزان المراجعة", icon: "M12 4v16M5 8h14M7 16h10" },
      { href: "/accounting/tax", label: "الإقرار الضريبي", icon: "M7 3h10v18l-5-3-5 3zM10 8h4M10 12h4" },
      { href: "/reports", label: "التقارير", icon: "M4 20V10M10 20V4M16 20v-7M22 20H2" },
    ],
  },
  {
    label: "النظام",
    links: [
      { href: "/compliance", label: "مركز الامتثال", icon: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4" },
      { href: "/security", label: "مركز الأمان", icon: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM12 8v8M8 12h8" },
      { href: "/settings", label: "الإعدادات", icon: "M12 15a3 3 0 100-6 3 3 0 000 6zM19 12l2-1-2-3-2 1-2-1V4h-4v4l-2 1-2-1-2 3 2 1v4l-2 1 2 3 2-1 2 1v4h4v-4l2-1 2 1 2-3-2-1z" },
    ],
  },
];

const logoutIcon = (
  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12H4m0 0l4-4m-4 4l4 4M10 4h7a3 3 0 013 3v10a3 3 0 01-3 3h-7" />
  </svg>
);

export function SidebarNav({ name, role }: { name: string; role: string }) {
  const pathname = usePathname();

  return (
    <aside className="no-print flex w-64 shrink-0 flex-col border-l border-ink-900/20 bg-ink-950 text-paper-100">
      <div className="px-5 pb-5 pt-5">
        <div className="mb-4 flex items-center justify-between border-b border-ink-800 pb-3">
          <span className="font-mono text-[9px] tracking-widest text-ink-400">SYS / MI'YAR</span>
          <span className="h-1.5 w-1.5 bg-brass-400 shadow-[0_0_8px_#c89937]" />
        </div>
        <div className="flex items-center gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center border border-brass-400 font-display text-lg font-extrabold text-brass-300">م</div>
          <div>
            <h2 className="font-display text-xl font-extrabold tracking-tight text-paper-50">مِعْيار</h2>
            <p className="micro !text-ink-400">المعيار السعودي للفوترة</p>
          </div>
        </div>
        <div className="mt-4 border border-ink-800 bg-ink-900/70 p-3">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-bold text-paper-50">{name}</p>
              <p className="mt-0.5 text-[10px] font-bold tracking-wide text-brass-300">{role}</p>
            </div>
            <button
              type="button"
              onClick={() => signOut({ callbackUrl: "/login" })}
              title="تسجيل الخروج"
              aria-label="تسجيل الخروج"
              className="shrink-0 border border-ink-700 p-1.5 text-ink-400 transition hover:border-rose-500/60 hover:bg-rose-500/10 hover:text-rose-300"
            >
              {logoutIcon}
            </button>
          </div>
          <button
            type="button"
            onClick={() => signOut({ callbackUrl: "/login" })}
            className="mt-2 flex w-full items-center justify-center gap-1.5 border border-ink-700 px-2 py-1.5 text-[11px] font-bold text-ink-300 transition hover:border-rose-500/60 hover:bg-rose-500/10 hover:text-rose-300"
          >
            {logoutIcon}
            تسجيل الخروج
          </button>
        </div>
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto px-3 pb-6">
        {groups.map((group, gi) => (
          <div key={group.label}>
            <p className="mb-2 flex items-center gap-2 px-2">
              <span className="font-mono text-[9px] text-brass-400">{String(gi + 1).padStart(2, "0")}</span>
              <span className="eyebrow !text-ink-400">{group.label}</span>
              <span className="h-px flex-1 bg-ink-800" />
            </p>
            <div className="space-y-0.5">
              {group.links.map((link) => {
                if (link.href === "/security" && role !== "ADMIN") return null;
                const active = pathname === link.href || pathname.startsWith(link.href + "/");
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={cn(
                      "group flex items-center gap-2.5 border-r-2 px-3 py-2 text-[13px] font-bold transition",
                      active
                        ? "border-brass-400 bg-ink-800 text-paper-50"
                        : "border-transparent text-ink-300 hover:border-brass-500/40 hover:bg-ink-900 hover:text-paper-50",
                    )}
                  >
                    <svg className={cn("h-4 w-4 shrink-0", active ? "text-brass-300" : "text-ink-500 group-hover:text-brass-300")} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                      <path strokeLinecap="round" strokeLinejoin="round" d={link.icon} />
                    </svg>
                    {link.label}
                    {active && <span className="ms-auto h-1.5 w-1.5 bg-brass-400" />}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-ink-800 px-5 py-4 text-center font-mono text-[9px] leading-relaxed text-ink-500">
        MIT · OPEN SOURCE
        <br />
        ZATCA READY · v1.0
      </div>
    </aside>
  );
}
