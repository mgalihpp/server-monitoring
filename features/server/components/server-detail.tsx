"use client";

import {
  Activity,
  Cpu,
  Gauge,
  HardDrive,
  MemoryStick,
  Network,
  Server,
  Settings2,
  Thermometer,
  TimerReset,
} from "lucide-react";
import Link from "next/link";
import { notFound, useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  SeriesCharts,
  type SeriesPoint,
} from "@/features/server/components/series-charts";
import { StatusBadge } from "@/features/server/components/status-badge";
import { TopProcesses } from "@/features/server/components/top-processes";
import { topProcesses } from "@/features/server/lib/metrics";
import {
  formatBytes,
  formatDuration,
  formatRate,
} from "@/features/server/lib/status";
import { type RouterOutputs, trpc } from "@/lib/trpc/client";

type Detail = RouterOutputs["server"]["detail"];
type Range = "1h" | "6h" | "24h";
const RANGES: Array<{ value: Range; label: string }> = [
  { value: "1h", label: "Last hour" },
  { value: "6h", label: "Last 6 hours" },
  { value: "24h", label: "Last 24 hours" },
];

function LiveCard({
  icon,
  label,
  value,
  sub,
  percent,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub?: string;
  percent?: number;
}) {
  return (
    <Card className="overflow-hidden rounded-2xl border-border/70 bg-card/80">
      <CardHeader className="flex flex-row items-center justify-between pb-2 pt-5">
        <CardTitle className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          {icon}
          {label}
        </CardTitle>
        <span className="size-2 rounded-full bg-emerald-400 shadow-[0_0_12px] shadow-emerald-400/70" />
      </CardHeader>
      <CardContent className="pb-5">
        <span className="font-mono text-3xl font-semibold tracking-[-0.06em]">
          {value}
        </span>
        {sub ? (
          <span className="mt-1 block text-xs text-muted-foreground">
            {sub}
          </span>
        ) : null}
        {typeof percent === "number" ? (
          <Progress
            value={Math.min(100, Math.max(0, percent))}
            className="mt-4 h-1.5"
          />
        ) : null}
      </CardContent>
    </Card>
  );
}

export function ServerDetail({
  serverId,
  initialDetail,
  initialSeries,
}: {
  serverId: string;
  initialDetail: Detail;
  initialSeries: SeriesPoint[];
}) {
  const router = useRouter();
  const [range, setRange] = useState<Range>("1h");
  const detailQuery = trpc.server.detail.useQuery(
    { serverId },
    { initialData: initialDetail, refetchInterval: 10_000 },
  );
  const latestQuery = trpc.metrics.latest.useQuery(
    { serverId },
    { refetchInterval: 10_000 },
  );
  const seriesQuery = trpc.metrics.series.useQuery(
    { serverId, range },
    {
      initialData: range === "1h" ? initialSeries : undefined,
      refetchInterval: 30_000,
    },
  );
  const serversQuery = trpc.server.list.useQuery(undefined, {
    refetchInterval: 10_000,
  });
  const detail = detailQuery.data;
  if (!detail) notFound();
  const latest = latestQuery.data ?? detail.latest;
  const series = seriesQuery.data ?? [];
  const memory =
    latest && latest.memTotal > 0
      ? `${formatBytes(latest.memUsed)} / ${formatBytes(latest.memTotal)}`
      : "No memory sample";
  const hostname = latest?.os?.hostname ?? detail.hostname ?? detail.id;
  const osLine = latest?.os
    ? `${latest.os.distro} ${latest.os.release} · ${latest.os.arch}`
    : "OS information unavailable";

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
        <div>
          <div className="mb-3 flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
              <Server className="size-5" />
            </span>
            <StatusBadge status={detail.status} />
          </div>
          <h1 className="text-3xl font-semibold tracking-[-0.05em] md:text-4xl">
            {detail.name}
          </h1>
          <p className="mt-2 font-mono text-xs text-muted-foreground">
            {hostname} <span className="mx-1 text-border">/</span> {osLine}{" "}
            <span className="mx-1 text-border">/</span> up{" "}
            {latest ? formatDuration(latest.uptime) : "—"}
          </p>
        </div>
        <Select
          value={serverId}
          onValueChange={(value) => router.push(`/dashboard/${value}`)}
        >
          <SelectTrigger className="w-full rounded-xl md:w-56">
            <SelectValue placeholder="Switch server" />
          </SelectTrigger>
          <SelectContent>
            {serversQuery.data?.map((server) => (
              <SelectItem key={server.id} value={server.id}>
                {server.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          asChild
          variant="outline"
          className="w-full rounded-xl md:w-auto"
        >
          <Link href={`/dashboard/${serverId}/logs`}>
            <Activity className="mr-2 size-4" />
            PM2 Logs
          </Link>
        </Button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {latest ? (
          <>
            <LiveCard
              icon={<Cpu className="size-4" />}
              label="CPU load"
              value={`${Math.round(latest.cpuUsage)}%`}
              percent={latest.cpuUsage}
            />
            <LiveCard
              icon={<MemoryStick className="size-4" />}
              label="Memory"
              value={`${Math.round(latest.memUsedPercent)}%`}
              sub={memory}
              percent={latest.memUsedPercent}
            />
            <LiveCard
              icon={<HardDrive className="size-4" />}
              label="Disk peak"
              value={`${Math.round(latest.diskMax)}%`}
              sub={`${latest.disk.length} mounted volume${latest.disk.length === 1 ? "" : "s"}`}
              percent={latest.diskMax}
            />
            <LiveCard
              icon={
                <Network className="size-4 text-emerald-700 dark:text-emerald-300" />
              }
              label="Network"
              value={formatRate(latest.netRx)}
              sub={`${formatRate(latest.netTx)} outbound`}
            />
          </>
        ) : (
          ["cpu", "memory", "disk", "network"].map((key) => (
            <Skeleton key={key} className="h-40 rounded-2xl" />
          ))
        )}
      </div>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-semibold tracking-tight">
              Telemetry history
            </h2>
            <span className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
              auto-refresh
            </span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Rollups from the agent heartbeat stream.
          </p>
        </div>
        <div className="flex flex-wrap gap-1 rounded-xl border bg-card/70 p-1">
          {RANGES.map((item) => (
            <Button
              key={item.value}
              variant={range === item.value ? "default" : "ghost"}
              size="sm"
              className="rounded-lg text-xs"
              onClick={() => setRange(item.value)}
            >
              {item.label}
            </Button>
          ))}
        </div>
      </div>
      <SeriesCharts data={series} />
      <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        {latest ? <TopProcesses processes={topProcesses(latest)} /> : null}
        <Card className="rounded-2xl border-border/70 bg-card/80">
          <CardHeader className="pb-3 pt-5">
            <CardTitle className="flex items-center gap-2 text-sm font-medium">
              <Settings2 className="size-4 text-emerald-700 dark:text-emerald-300" />
              System details
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center gap-3">
              <TimerReset className="size-4 text-emerald-700 dark:text-emerald-300" />
              <span className="text-muted-foreground">Uptime</span>
              <span className="ml-auto font-mono text-xs">
                {latest ? formatDuration(latest.uptime) : "—"}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <Thermometer className="size-4 text-emerald-700 dark:text-emerald-300" />
              <span className="text-muted-foreground">CPU temperature</span>
              <span className="ml-auto font-mono text-xs">
                {latest?.cpuTemp ? `${latest.cpuTemp.toFixed(1)}°C` : "—"}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <Gauge className="size-4 text-emerald-700 dark:text-emerald-300" />
              <span className="text-muted-foreground">Connections</span>
              <span className="ml-auto font-mono text-xs">
                {latest
                  ? `${latest.connections.tcp} TCP · ${latest.connections.udp} UDP`
                  : "—"}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
