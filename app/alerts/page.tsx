import { AlertsPageClient } from "@/features/alerts/components/alerts-page-client";
import { getServerTrpc } from "@/server/trpc/server";

export default async function AlertsPage() {
  const trpc = await getServerTrpc();
  const [servers, openAlerts] = await Promise.all([
    trpc.alerts.list(),
    trpc.alerts.open(),
  ]);
  return (
    <AlertsPageClient initialServers={servers} initialOpenAlerts={openAlerts} />
  );
}
