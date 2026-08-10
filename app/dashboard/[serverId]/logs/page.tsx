import { notFound, redirect } from "next/navigation";
import { Pm2LogsView } from "@/features/pm2/components/pm2-logs-view";
import { getServerTrpc } from "@/server/trpc/server";

export default async function Pm2LogsPage({
  params,
}: {
  params: Promise<{ serverId: string }>;
}) {
  const { serverId } = await params;
  const trpc = await getServerTrpc();
  try {
    const [servers, processes, apps, logs] = await Promise.all([
      trpc.server.list(),
      trpc.pm2.processes({ serverId }),
      trpc.pm2.apps({ serverId }),
      trpc.pm2.logs({ serverId, limit: 200 }),
    ]);
    return (
      <Pm2LogsView
        serverId={serverId}
        initialServers={servers}
        initialProcesses={processes}
        initialApps={apps}
        initialLogs={logs}
      />
    );
  } catch (error) {
    const code = (error as { data?: { code?: string } }).data?.code;
    if (code === "UNAUTHORIZED") redirect("/login");
    notFound();
  }
}
