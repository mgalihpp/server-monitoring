import { notFound, redirect } from "next/navigation";
import { ServerDetail } from "@/features/server/components/server-detail";
import { getServerTrpc } from "@/server/trpc/server";

export default async function ServerDetailPage({
  params,
}: {
  params: Promise<{ serverId: string }>;
}) {
  const { serverId } = await params;
  const trpc = await getServerTrpc();
  let detail: Awaited<ReturnType<typeof trpc.server.detail>>;
  try {
    detail = await trpc.server.detail({ serverId });
  } catch (error) {
    const code = (error as { data?: { code?: string } }).data?.code;
    if (code === "UNAUTHORIZED") redirect("/login");
    notFound();
  }
  const initialSeries = await trpc.metrics.series({ serverId, range: "1h" });
  return (
    <ServerDetail
      serverId={serverId}
      initialDetail={detail}
      initialSeries={initialSeries}
    />
  );
}
