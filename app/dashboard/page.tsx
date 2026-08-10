import { redirect } from "next/navigation";
import { ServerList } from "@/features/server/components/server-list";
import { getServerTrpc } from "@/server/trpc/server";

export default async function DashboardPage() {
  const trpc = await getServerTrpc();

  let servers: Awaited<ReturnType<typeof trpc.server.list>> = [];
  try {
    servers = await trpc.server.list();
  } catch {
    redirect("/login");
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-primary dark:text-chart-2">
            Fleet overview
          </p>
          <h1 className="text-3xl font-semibold tracking-[-0.04em] md:text-4xl">
            Good morning, operator.
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            A quiet view of every machine under your watch.
          </p>
        </div>
        <div className="rounded-2xl border bg-card/70 px-4 py-3 text-right shadow-sm">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            Fleet status
          </p>
          <p className="mt-1 font-mono text-sm font-semibold">
            {servers.filter((server) => server.status === "online").length} /{" "}
            {servers.length} online
          </p>
        </div>
      </div>
      <ServerList initialData={servers} />
    </div>
  );
}
