import { redirect } from "next/navigation";
import { SidebarNav } from "@/components/layout/SidebarNav";
import { requireAuth } from "@/lib/rbac";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  let user;
  try {
    user = await requireAuth();
  } catch {
    redirect("/login");
  }

  return (
    <div className="flex min-h-screen">
      <SidebarNav name={user.name ?? "المستخدم"} role={user.role ?? ""} />
      <main className="app-main min-w-0 flex-1 p-5 sm:p-8">{children}</main>
    </div>
  );
}
