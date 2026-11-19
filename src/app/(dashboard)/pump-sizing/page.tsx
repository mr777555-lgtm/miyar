import { PumpSizingPanel } from "@/components/pump/PumpSizingPanel";
import { requireAuth } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function PumpSizingPage() {
  await requireAuth();
  return <PumpSizingPanel />;
}
