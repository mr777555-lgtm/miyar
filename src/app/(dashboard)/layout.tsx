import { redirect } from "next/navigation";
import { SidebarNav } from "@/components/layout/SidebarNav";
import { SubscriptionGate } from "@/components/layout/SubscriptionGate";
import { ThemeProvider } from "@/components/layout/ThemeProvider";
import { DEFAULT_CAPABILITIES, resolveCapabilities, type CapabilityMap } from "@/lib/capabilities";
import { requireAuth } from "@/lib/rbac";
import { DEFAULT_UI_THEME } from "@/lib/theme";
import { getUiTheme } from "@/lib/theme-store";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  let user;
  try {
    // التخطيط يسمح بالدخول لصفحات الإعداد؛ المنع الفعلي في requireAuth وSubscriptionGate
    user = await requireAuth(undefined, { allowInactive: true });
  } catch {
    redirect("/login");
  }

  // القائمة تُخفى حسب المصفوفة، لكن الحاسم الحقيقي هو فحص الـ API في كل طلب
  const capabilities: CapabilityMap = user.isPlatformAdmin
    ? DEFAULT_CAPABILITIES.ADMIN
    : await resolveCapabilities(user.tenantId, user.role);

  // هوية الشركة تُقرأ هنا ويحقنها ThemeProvider كمتغيرات CSS موثوقة،
  // بحيث يمكن تعديلها فوراً من داخل التطبيق دون إعادة تحميل الصفحة.
  let theme;
  try {
    theme = await getUiTheme(user.activeTenantId ?? user.tenantId);
  } catch {
    /* تعذّر قراءة الثيم لا يمنع دخول المستخدم — تبقى الهوية الافتراضية */
  }

  return (
    <ThemeProvider initial={theme ?? DEFAULT_UI_THEME}>
      <div className="flex min-h-screen">
        <SidebarNav
          name={user.name ?? "المستخدم"}
          role={user.role ?? ""}
          isPlatformAdmin={Boolean(user.isPlatformAdmin)}
          capabilities={capabilities}
        />
        <main className="app-main min-w-0 flex-1 p-5 sm:p-8">
          <SubscriptionGate>{children}</SubscriptionGate>
        </main>
      </div>
    </ThemeProvider>
  );
}
