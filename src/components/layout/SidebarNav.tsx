"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import type { CapabilityMap } from "@/lib/capabilities";
import { NAV_GROUPS } from "@/lib/navigation";
import { roleLabel } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { useUiTheme } from "./ThemeProvider";

const logoutIcon = (
  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12H4m0 0l4-4m-4 4l4 4M10 4h7a3 3 0 013 3v10a3 3 0 01-3 3h-7" />
  </svg>
);

export function SidebarNav({
  name,
  role,
  isPlatformAdmin = false,
  capabilities,
  brand,
}: {
  name: string;
  role: string;
  isPlatformAdmin?: boolean;
  capabilities?: CapabilityMap;
  brand?: { appName: string; tagline: string; logoText: string; logoUrl: string };
}) {
  const pathname = usePathname();
  const { theme } = useUiTheme();
  const identity = {
    appName: theme.appName || brand?.appName || "مِعْيار",
    tagline: theme.tagline || brand?.tagline || "المعيار السعودي للفوترة",
    logoText: theme.logoText || brand?.logoText || "م",
    logoUrl: theme.logoUrl || brand?.logoUrl || "",
  };
  const hidden = new Set(theme.navHidden);

  return (
    <aside className="no-print sticky top-0 flex h-screen w-64 shrink-0 flex-col border-l border-line-300 bg-ink-950 text-paper-100">
      <div className="px-5 pb-5 pt-5">
        <div className="mb-4 flex items-center justify-between border-b border-ink-800 pb-3">
          <span className="font-mono text-[9px] tracking-widest text-ink-400">SYS / CONTROL</span>
          <span className="h-1.5 w-1.5 bg-brass-400 shadow-[0_0_8px_var(--c-brass-400,#c89937)]" />
        </div>
        <div className="flex items-center gap-3">
          {identity.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={identity.logoUrl} alt="" className="h-11 w-11 shrink-0 border border-brass-400 object-contain" />
          ) : (
            <div className="grid h-11 w-11 shrink-0 place-items-center border border-brass-400 font-display text-lg font-extrabold text-brass-300">
              {identity.logoText}
            </div>
          )}
          <div className="min-w-0">
            <h2 className="truncate font-display text-xl font-extrabold tracking-tight text-paper-50">{identity.appName}</h2>
            <p className="micro !text-ink-400">{identity.tagline}</p>
          </div>
        </div>
        <div className="mt-4 border border-ink-800 bg-ink-900/70 p-3">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-bold text-paper-50">{name}</p>
              <p className="mt-0.5 text-[10px] font-bold tracking-wide text-brass-300">{roleLabel(role)}</p>
            </div>
            <button
              type="button"
              onClick={() => signOut({ callbackUrl: "/login" })}
              title="تسجيل الخروج"
              aria-label="تسجيل الخروج"
              className="shrink-0 border border-ink-700 p-1.5 text-ink-400 transition hover:border-danger-500/60 hover:bg-danger-500/10 hover:text-danger-300"
            >
              {logoutIcon}
            </button>
          </div>
          <button
            type="button"
            onClick={() => signOut({ callbackUrl: "/login" })}
            className="mt-2 flex w-full items-center justify-center gap-1.5 border border-ink-700 px-2 py-1.5 text-[11px] font-bold text-ink-300 transition hover:border-danger-500/60 hover:bg-danger-500/10 hover:text-danger-300"
          >
            {logoutIcon}
            تسجيل الخروج
          </button>
        </div>
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto px-3 pb-6">
        {NAV_GROUPS.map((group, gi) => {
          const visible = group.links.filter((link) => {
            if (hidden.has(link.href)) return false;
            if (link.ownerOnly && !isPlatformAdmin) return false;
            if (link.capability && !isPlatformAdmin && capabilities?.[link.capability] !== true) return false;
            return true;
          });
          if (visible.length === 0) return null;
          return (
            <div key={group.label}>
              <p className="mb-2 flex items-center gap-2 px-2">
                <span className="font-mono text-[9px] text-brass-400">{String(gi + 1).padStart(2, "0")}</span>
                <span className="eyebrow !text-ink-400">{group.label}</span>
                <span className="h-px flex-1 bg-ink-800" />
              </p>
              <div className="space-y-0.5">
                {visible.map((link) => {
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
          );
        })}
      </nav>

      <div className="border-t border-ink-800 px-5 py-4 text-center font-mono text-[9px] leading-relaxed text-ink-500">
        MIT · OPEN SOURCE
        <br />
        جاهزية للاختبار — غير معتمد رسمياً
      </div>
    </aside>
  );
}
