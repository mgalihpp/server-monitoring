"use client";

import {
  ArrowRight,
  Cpu,
  HardDrive,
  MemoryStick,
  Network,
  Radio,
  Server,
} from "lucide-react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/features/server/components/status-badge";
import { formatRate } from "@/features/server/lib/status";
import { type RouterOutputs, trpc } from "@/lib/trpc/client";

type ServerListItem = RouterOutputs["server"]["list"][number];

function MiniStat({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
          {label}
        </p>
        <p className="truncate font-mono text-sm font-semibold tracking-tight">
          {value}
        </p>
      </div>
    </div>
  );
}

export function ServerList({ initialData }: { initialData: ServerListItem[] }) {
  const query = trpc.server.list.useQuery(undefined, {
    initialData,
    refetchInterval: 10_000,
  });
  const rows = query.data ?? [];

  if (query.isLoading) {
    return (
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {["a", "b", "c"].map((key) => (
          <Skeleton key={key} className="h-64 rounded-2xl" />
        ))}
      </div>
    );
  }

  if (!rows.length) {
    return (
      <Card className="overflow-hidden rounded-2xl border-dashed">
        <CardContent className="flex flex-col items-center justify-center px-6 py-20 text-center">
          <div className="mb-5 flex size-16 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Radio className="size-7" />
          </div>
          <h2 className="text-xl font-semibold tracking-tight">
            Your fleet is quiet
          </h2>
          <p className="mt-2 max-w-md text-sm leading-6 text-muted-foreground">
            Deploy the VPSentinel agent to your first VPS and its heartbeat will
            appear here automatically.
          </p>
          <code className="mt-6 rounded-lg bg-muted px-3 py-2 font-mono text-xs text-muted-foreground">
            bun run deploy:agent
          </code>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
      {rows.map((server) => (
        <Link
          key={server.id}
          href={`/dashboard/${server.id}`}
          className="group block"
        >
          <Card className="relative h-full overflow-hidden rounded-2xl border-border/70 bg-card/80 transition-all duration-300 hover:-translate-y-1 hover:border-primary/40 hover:shadow-xl hover:shadow-primary/5">
            <div
              className={`absolute inset-x-0 top-0 h-1 ${server.status === "online" ? "bg-emerald-400" : server.status === "stale" ? "bg-amber-400" : "bg-zinc-400"}`}
            />
            <CardHeader className="flex flex-row items-start justify-between gap-3 pb-5 pt-6">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-muted text-muted-foreground transition-colors group-hover:border-emerald-500/25 group-hover:bg-emerald-500/15 group-hover:text-emerald-700 dark:group-hover:text-emerald-300">
                  <Server className="size-5" />
                </span>
                <div className="min-w-0">
                  <CardTitle className="truncate text-base tracking-tight">
                    {server.name}
                  </CardTitle>
                  <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">
                    {server.hostname ?? server.id}
                  </p>
                </div>
              </div>
              <StatusBadge status={server.status} />
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-x-4 gap-y-5">
              <MiniStat
                label="CPU"
                value={
                  server.latest ? `${Math.round(server.latest.cpuUsage)}%` : "—"
                }
                icon={<Cpu className="size-4" />}
              />
              <MiniStat
                label="Memory"
                value={
                  server.latest
                    ? `${Math.round(server.latest.memUsedPercent)}%`
                    : "—"
                }
                icon={<MemoryStick className="size-4" />}
              />
              <MiniStat
                label="Disk peak"
                value={
                  server.latest ? `${Math.round(server.latest.diskMax)}%` : "—"
                }
                icon={<HardDrive className="size-4" />}
              />
              <MiniStat
                label="Network"
                value={
                  server.latest
                    ? formatRate(server.latest.netRx + server.latest.netTx)
                    : "—"
                }
                icon={<Network className="size-4" />}
              />
            </CardContent>
            <div className="mt-5 flex items-center justify-between border-t px-6 py-4 text-xs text-muted-foreground">
              <span>Open telemetry</span>
              <ArrowRight className="size-4 transition-transform group-hover:translate-x-1 group-hover:text-primary group-hover:dark:text-chart-2" />
            </div>
          </Card>
        </Link>
      ))}
    </div>
  );
}
