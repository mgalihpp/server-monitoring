"use client";

import { Activity, HardDrive, MemoryStick, Network } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import { formatRate } from "@/features/server/lib/status";
import type { RouterOutputs } from "@/lib/trpc/client";

export type SeriesPoint = RouterOutputs["metrics"]["series"][number];

const cpuConfig = {
  cpu: { label: "CPU", color: "var(--chart-1)" },
} satisfies ChartConfig;
const memConfig = {
  mem: { label: "Memory", color: "var(--chart-2)" },
} satisfies ChartConfig;
const diskConfig = {
  disk: { label: "Disk", color: "var(--chart-3)" },
} satisfies ChartConfig;
const netConfig = {
  netRx: { label: "Inbound", color: "var(--chart-1)" },
  netTx: { label: "Outbound", color: "var(--chart-4)" },
} satisfies ChartConfig;

const timeFormatter = (value: string | number | Date) =>
  new Date(value).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

const chartMeta = {
  cpu: { title: "CPU utilization", icon: Activity, accent: "text-chart-1" },
  mem: { title: "Memory pressure", icon: MemoryStick, accent: "text-chart-2" },
  disk: { title: "Disk utilization", icon: HardDrive, accent: "text-chart-3" },
} as const;

function PercentChart({
  data,
  config,
  dataKey,
}: {
  data: SeriesPoint[];
  config: ChartConfig;
  dataKey: "cpu" | "mem" | "disk";
}) {
  const meta = chartMeta[dataKey];
  const Icon = meta.icon;
  return (
    <Card className="overflow-hidden rounded-2xl border-border/70 bg-card/80">
      <CardHeader className="flex flex-row items-center justify-between pb-0 pt-5">
        <CardTitle className="flex items-center gap-2 text-sm font-medium">
          <Icon className={`size-4 ${meta.accent}`} />
          {meta.title}
        </CardTitle>
        <span className="font-mono text-[10px] text-muted-foreground">
          0—100%
        </span>
      </CardHeader>
      <CardContent className="pt-3">
        <ChartContainer config={config} className="h-52 w-full">
          <AreaChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
            <defs>
              <linearGradient
                id={`fill-${dataKey}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop
                  offset="5%"
                  stopColor={`var(--color-${dataKey})`}
                  stopOpacity={0.35}
                />
                <stop
                  offset="95%"
                  stopColor={`var(--color-${dataKey})`}
                  stopOpacity={0.02}
                />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            <XAxis
              dataKey="ts"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              tickFormatter={timeFormatter}
              minTickGap={34}
            />
            <YAxis
              domain={[0, 100]}
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              width={30}
              tickFormatter={(value: number) => `${value}`}
            />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  labelFormatter={(_, payload) =>
                    payload?.[0]?.payload?.ts
                      ? new Date(payload[0].payload.ts).toLocaleString()
                      : ""
                  }
                />
              }
            />
            <Area
              dataKey={dataKey}
              type="monotone"
              stroke={`var(--color-${dataKey})`}
              fill={`url(#fill-${dataKey})`}
              strokeWidth={2}
              dot={false}
            />
          </AreaChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}

function NetworkChart({ data }: { data: SeriesPoint[] }) {
  return (
    <Card className="overflow-hidden rounded-2xl border-border/70 bg-card/80">
      <CardHeader className="flex flex-row items-center justify-between pb-0 pt-5">
        <CardTitle className="flex items-center gap-2 text-sm font-medium">
          <Network className="size-4 text-primary" />
          Network throughput
        </CardTitle>
        <span className="font-mono text-[10px] text-muted-foreground">
          in / out
        </span>
      </CardHeader>
      <CardContent className="pt-3">
        <ChartContainer config={netConfig} className="h-52 w-full">
          <LineChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            <XAxis
              dataKey="ts"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              tickFormatter={timeFormatter}
              minTickGap={34}
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              width={64}
              tickFormatter={(value: number) => formatRate(value)}
            />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  labelFormatter={(_, payload) =>
                    payload?.[0]?.payload?.ts
                      ? new Date(payload[0].payload.ts).toLocaleString()
                      : ""
                  }
                />
              }
            />
            <Line
              dataKey="netRx"
              type="monotone"
              stroke="var(--color-netRx)"
              strokeWidth={2}
              dot={false}
            />
            <Line
              dataKey="netTx"
              type="monotone"
              stroke="var(--color-netTx)"
              strokeWidth={2}
              dot={false}
            />
          </LineChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}

export function SeriesCharts({ data }: { data: SeriesPoint[] }) {
  if (!data.length) {
    return (
      <Card className="rounded-2xl border-dashed">
        <CardContent className="flex min-h-56 flex-col items-center justify-center text-center">
          <Activity className="mb-3 size-7 text-muted-foreground/50" />
          <p className="text-sm font-medium">Waiting for rollup data</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Charts will appear after the agent reports a few samples.
          </p>
        </CardContent>
      </Card>
    );
  }
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <PercentChart data={data} config={cpuConfig} dataKey="cpu" />
      <PercentChart data={data} config={memConfig} dataKey="mem" />
      <PercentChart data={data} config={diskConfig} dataKey="disk" />
      <NetworkChart data={data} />
    </div>
  );
}
