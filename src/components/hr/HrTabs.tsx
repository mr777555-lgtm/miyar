"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/hr", label: "الموظفون" },
  { href: "/hr/contracts", label: "العقود" },
  { href: "/hr/leaves", label: "الإجازات" },
  { href: "/hr/attendance", label: "الحضور والانصراف" },
  { href: "/hr/payroll", label: "مسير الرواتب" },
];

export function HrTabs() {
  const pathname = usePathname();
  return (
    <nav className="no-print flex flex-wrap gap-2 border-b border-ink-900/10 pb-3">
      {LINKS.map((link) => {
        const active = pathname === link.href;
        return (
          <Link
            key={link.href}
            href={link.href}
            className={cn(
              "border px-3 py-1.5 text-xs font-bold transition",
              active
                ? "border-brand-700 bg-brand-50 text-brand-700"
                : "border-ink-900/15 text-slate-600 hover:border-brand-500 hover:text-brand-700",
            )}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
