import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { SidebarNav } from "@/components/layout/SidebarNav";
import { authOptions } from "@/lib/auth";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");

  return (
    <div className="flex min-h-screen">
      <SidebarNav name={session.user.name ?? "المستخدم"} role={session.user.role ?? ""} />
      <main className="app-main min-w-0 flex-1 p-5 sm:p-8">{children}</main>
    </div>
  );
}
