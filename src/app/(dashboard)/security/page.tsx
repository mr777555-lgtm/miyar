import { redirect } from "next/navigation";
import { SecurityCenter } from "@/components/security/SecurityCenter";
import { logRequestEvent } from "@/lib/security/audit";
import { requireAuth } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function SecurityPage() {
  const user = await requireAuth();
  // بوابة الصفحة مطابقة للـ API: كل طلبات المركز محصورة بمتحكم المنصة، فلا نعرضها لغيره.
  if (!user.isPlatformAdmin) {
    await logRequestEvent({
      type: "FORBIDDEN",
      severity: "warning",
      detail: `محاولة فتح مركز الأمان بصلاحية ${user.role}`,
      source: "api",
    }, { required: true });
    redirect("/dashboard");
  }
  return <SecurityCenter />;
}
