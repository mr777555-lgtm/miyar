import { PumpSizingPanel } from "@/components/pump/PumpSizingPanel";
import { requireAuth } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function PumpSizingPage({
  searchParams,
}: {
  searchParams: Promise<{ section?: string }>;
}) {
  await requireAuth();
  const { section } = await searchParams;
  return <PumpSizingPanel section={section} />;
}
