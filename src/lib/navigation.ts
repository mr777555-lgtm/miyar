import type { CapabilityKey } from "./capabilities";

/** مصدر واحد لعناصر القائمة الجانبية، يُستخدم للعرض وللتحقق من أسماء العناصر المخفية. */
export type NavLink = {
  href: string;
  label: string;
  icon: string;
  capability?: CapabilityKey;
  ownerOnly?: boolean;
};

export type NavGroup = { label: string; links: NavLink[] };

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "رئيسية",
    links: [
      { href: "/dashboard", label: "لوحة التحكم", icon: "M3 11l9-8 9 8v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z" },
      { href: "/pos", label: "نقاط البيع", icon: "M4 5h16v11H4zM7 20h10M9 9h6M9 12h4", capability: "invoices.create" },
      { href: "/pos/close", label: "ختام جلسة الكاشير", icon: "M5 4h14v16H5zM8 8h8M8 12h5M8 16h3", capability: "pos.session.close" },
      { href: "/pump-sizing", label: "مكتب التصميم", icon: "M12 3v7m0 0l-4 4m4-4l4 4M5 17h14M7 17v3m10-3v3M12 3a2 2 0 100 4 2 2 0 000-4z", capability: "pump.use" },
    ],
  },
  {
    label: "المبيعات",
    links: [
      { href: "/quotations", label: "عروض الأسعار", icon: "M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h4", capability: "quotations.view" },
      { href: "/sales-orders", label: "أوامر البيع", icon: "M6 3h12v18l-6-4-6 4zM9 8h6M9 12h6", capability: "salesOrders.view" },
      { href: "/customers", label: "العملاء", icon: "M16 20v-2a4 4 0 00-4-4H7a4 4 0 00-4 4v2M9.5 10a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM17 11l2 2 3-3", capability: "customers.view" },
      { href: "/invoices", label: "الفواتير", icon: "M6 3h9l4 4v14H6zM15 3v5h4M9 13h7M9 17h5", capability: "invoices.view" },
      { href: "/recurring-invoices", label: "الفواتير المتكررة", icon: "M4 4h16v16H4zM8 8h8M8 12h8M8 16h5M16 8h2v2h-2z", capability: "invoices.view" },
    ],
  },
  {
    label: "المشتريات",
    links: [
      { href: "/suppliers", label: "الموردون", icon: "M4 5h16v14H4zM8 9h8M8 13h5", capability: "purchase.view" },
      { href: "/purchases/orders", label: "أوامر الشراء", icon: "M6 3h12v18l-6-4-6 4zM9 8h6M9 12h6", capability: "purchase.view" },
      { href: "/purchases/invoices", label: "فواتير الموردين", icon: "M6 3h9l4 4v14H6zM15 3v5h4M9 13h7M9 17h5", capability: "purchase.view" },
    ],
  },
  {
    label: "المخزون",
    links: [
      { href: "/products", label: "المنتجات", icon: "M4 7l8-4 8 4-8 4zM4 7v10l8 4 8-4V7M12 11v10", capability: "products.view" },
      { href: "/products/import", label: "استيراد أصناف", icon: "M12 3v12m0 0l-4-4m4 4l4-4M4 17v3h16v-3", capability: "products.manage" },
      { href: "/inventory", label: "المخزون", icon: "M3 7h18v13H3zM7 7V4h10v3M8 12h8", capability: "inventory.view" },
    ],
  },
  {
    label: "المحاسبة",
    links: [
      { href: "/accounting/accounts", label: "شجرة الحسابات", icon: "M12 4v5M5 20v-5h14v5M12 9v6M5 15h14", capability: "accounting.view" },
      { href: "/accounting/journal", label: "القيود", icon: "M5 4h14v16H5zM8 8h8M8 12h8M8 16h5", capability: "accounting.view" },
      { href: "/accounting/vouchers", label: "سندات القبض والصرف", icon: "M6 3h12v18l-6-4-6 4zM9 8h6M9 12h6", capability: "accounting.view" },
      { href: "/accounting/cash-statement", label: "كشف الصندوق والبنك", icon: "M4 5h16v14H4zM8 9h8M8 13h5M8 17h3", capability: "accounting.view" },
      { href: "/accounting/bank-reconciliation", label: "التسوية البنكية", icon: "M3 6h18v12H3zM3 10h18M7 14h4", capability: "accounting.reconcile" },
      { href: "/accounting/trial-balance", label: "ميزان المراجعة", icon: "M12 4v16M5 8h14M7 16h10", capability: "accounting.view" },
      { href: "/accounting/tax", label: "الإقرار الضريبي", icon: "M7 3h10v18l-5-3-5 3zM10 8h4M10 12h4", capability: "reports.view" },
      { href: "/reports", label: "التقارير", icon: "M4 20V10M10 20V4M16 20v-7M22 20H2", capability: "reports.view" },
    ],
  },
  {
    label: "الموارد البشرية",
    links: [
      { href: "/hr", label: "الموظفون", icon: "M16 20v-2a4 4 0 00-4-4H7a4 4 0 00-4 4v2M9.5 10a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM17 11l2 2 3-3", capability: "hr.view" },
      { href: "/hr/contracts", label: "العقود", icon: "M7 3h10v18l-5-3-5 3zM10 8h4M10 12h4", capability: "hr.view" },
      { href: "/hr/leaves", label: "الإجازات", icon: "M5 4h14v16H5zM9 4v16M13 9h3M13 13h3", capability: "hr.view" },
      { href: "/hr/attendance", label: "الحضور والانصراف", icon: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2", capability: "hr.view" },
      { href: "/hr/payroll", label: "مسير الرواتب", icon: "M4 5h16v14H4zM8 9h8M8 13h5M8 16h3", capability: "hr.view" },
    ],
  },
  {
    label: "النظام",
    links: [
      { href: "/companies", label: "الشركات والتسجيل", icon: "M4 21V7l8-4 8 4v14M9 21v-6h6v6M8 10h2M14 10h2M8 13h2M14 13h2", ownerOnly: true },
      { href: "/subscription", label: "الاشتراك والتفعيل", icon: "M4 6h16v12H4zM4 10h16M8 15h3", ownerOnly: true },
      { href: "/users", label: "المستخدمون والأدوار", icon: "M16 20v-2a4 4 0 00-4-4H7a4 4 0 00-4 4v2M9.5 10a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM17 11l2 2 3-3", ownerOnly: true },
      { href: "/permissions", label: "مصفوفة الصلاحيات", icon: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4", ownerOnly: true },
      { href: "/compliance", label: "مركز الامتثال", icon: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4", capability: "compliance.view" },
      { href: "/security", label: "مركز الأمان", icon: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM12 8v8M8 12h8", ownerOnly: true },
      { href: "/settings", label: "الإعدادات", icon: "M12 15a3 3 0 100-6 3 3 0 000 6zM19 12l2-1-2-3-2 1-2-1V4h-4v4l-2 1-2-1-2 3 2 1v4l-2 1 2 3 2-1 2 1v4h4v-4l2-1 2 1 2-3-2-1z", capability: "settings.manage" },
      { href: "/settings/exchange-rates", label: "أسعار الصرف المُثبَّتة", icon: "M12 2v20M17 6H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6", capability: "settings.manage" },
    ],
  },
];

export const NAV_HREFS = NAV_GROUPS.flatMap((group) => group.links.map((link) => link.href));

/** لا يجوز إخفاء صفحة الإعدادات وإلا تعذّر على المستخدم استعادة هويته. */
export const PROTECTED_NAV_HREFS = ["/settings"];
