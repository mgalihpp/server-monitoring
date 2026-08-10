"use client";

import {
  Activity,
  ChevronRight,
  CircleDot,
  FileCode2,
  ListTree,
  Radio,
  RefreshCw,
  Server as ServerIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Pm2LogViewer } from "@/features/pm2/components/pm2-log-viewer";
import { Pm2Processes } from "@/features/pm2/components/pm2-processes";
import type { RouterOutputs } from "@/lib/trpc/client";
import { trpc } from "@/lib/trpc/client";

type ServerItem = RouterOutputs["server"]["list"][number];
type Processes = RouterOutputs["pm2"]["processes"];
type Logs = RouterOutputs["pm2"]["logs"];
type Tab = "processes" | "logs";

export function Pm2LogsView({
  serverId,
  initialServers,
  initialProcesses,
  initialApps,
  initialLogs,
}: {
  serverId: string;
  initialServers: ServerItem[];
  initialProcesses: Processes;
  initialApps: string[];
  initialLogs: Logs;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("processes");
  const [app, setApp] = useState("all");
  const [stream, setStream] = useState<"all" | "out" | "err">("all");
  const processesQuery = trpc.pm2.processes.useQuery(
    { serverId },
    { initialData: initialProcesses, refetchInterval: 30_000 },
  );
  const appsQuery = trpc.pm2.apps.useQuery(
    { serverId },
    { initialData: initialApps, refetchInterval: 30_000 },
  );
  const logInput = {
    serverId,
    ...(app !== "all" ? { app } : {}),
    ...(stream !== "all" ? { stream } : {}),
  } as { serverId: string; app?: string; stream?: "out" | "err" };
  const logsQuery = trpc.pm2.logs.useQuery(logInput, {
    initialData: initialLogs,
    refetchInterval: 10_000,
  });
  const processes = processesQuery.data ?? [];
  const apps = appsQuery.data ?? [];
  const logs = logsQuery.data ?? { items: [], nextCursor: null };
  const filterKey = `${app}:${stream}`;
  const onlineCount = processes.filter(
    (process) => process.status === "online",
  ).length;

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
        <div>
          <div className="mb-4 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-primary">
            <span className="flex size-5 items-center justify-center rounded-md bg-primary/10">
              <Radio className="size-3" />
            </span>
            Runtime observability{" "}
            <ChevronRight className="size-3 text-muted-foreground" /> PM2
          </div>
          <h1 className="text-3xl font-semibold tracking-[-0.055em] md:text-5xl">
            Process room.
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">
            A close-up view of application health and the signal coming off your
            production processes.
          </p>
        </div>
        <Select
          value={serverId}
          onValueChange={(value) => router.push(`/dashboard/${value}/logs`)}
        >
          <SelectTrigger className="w-full rounded-xl border-border/70 bg-card/70 lg:w-64">
            <SelectValue placeholder="Switch server" />
          </SelectTrigger>
          <SelectContent>
            {initialServers.map((server) => (
              <SelectItem key={server.id} value={server.id}>
                {server.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="rounded-2xl border-border/70 bg-card/70">
          <CardContent className="flex flex-col items-center gap-2 p-4 text-center">
            <span className="flex size-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-300">
              <Activity className="size-5" />
            </span>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                Online now
              </p>
              <p className="mt-1 text-2xl font-semibold tracking-tight">
                {onlineCount}
                <span className="ml-1 text-sm font-normal text-muted-foreground">
                  / {processes.length}
                </span>
              </p>
            </div>
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-border/70 bg-card/70">
          <CardContent className="flex flex-col items-center gap-2 p-4 text-center">
            <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <ListTree className="size-5" />
            </span>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                Tracked apps
              </p>
              <p className="mt-1 text-2xl font-semibold tracking-tight">
                {processes.length}
              </p>
            </div>
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-border/70 bg-card/70">
          <CardContent className="flex flex-col items-center gap-2 p-4 text-center">
            <span className="flex size-10 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-300">
              <FileCode2 className="size-5" />
            </span>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                Log retention
              </p>
              <p className="mt-1 text-2xl font-semibold tracking-tight">
                7
                <span className="ml-1 text-sm font-normal text-muted-foreground">
                  days
                </span>
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-col justify-between gap-4 border-b border-border/70 pb-3 sm:flex-row sm:items-center">
        <div className="flex items-center gap-1 rounded-xl bg-muted/50 p-1">
          <Button
            type="button"
            variant={tab === "processes" ? "default" : "ghost"}
            className="h-9 rounded-lg px-4 text-xs"
            onClick={() => setTab("processes")}
          >
            <ListTree className="mr-2 size-3.5" /> Processes
          </Button>
          <Button
            type="button"
            variant={tab === "logs" ? "default" : "ghost"}
            className="h-9 rounded-lg px-4 text-xs"
            onClick={() => setTab("logs")}
          >
            <FileCode2 className="mr-2 size-3.5" /> Logs
          </Button>
        </div>
        <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
          <CircleDot className="size-3 text-emerald-500" /> auto-refresh{" "}
          <span className="font-mono tracking-normal">
            {tab === "processes" ? "30s" : "10s"}
          </span>
          <RefreshCw className="ml-1 size-3" />
        </div>
      </div>

      {tab === "processes" ? (
        processesQuery.error ? (
          <Card className="rounded-2xl border-red-500/20 bg-red-500/5">
            <CardContent className="p-5 text-sm text-red-700 dark:text-red-300">
              Process data is temporarily unavailable. The agent may be offline;
              try again after the next heartbeat.
            </CardContent>
          </Card>
        ) : (
          <Pm2Processes processes={processes} />
        )
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card/60 p-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2 px-2 text-xs font-medium">
              <ServerIcon className="size-4 text-primary" /> Filter stream
            </div>
            <Select value={app} onValueChange={setApp}>
              <SelectTrigger className="h-9 w-full rounded-lg bg-background/60 text-xs sm:w-52">
                <SelectValue placeholder="All applications" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All applications</SelectItem>
                {apps.map((name) => (
                  <SelectItem key={name} value={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="flex gap-1 rounded-lg bg-muted/60 p-1">
              <Button
                type="button"
                variant={stream === "all" ? "secondary" : "ghost"}
                size="sm"
                className="h-7 rounded-md px-3 text-[11px]"
                onClick={() => setStream("all")}
              >
                All
              </Button>
              <Button
                type="button"
                variant={stream === "out" ? "secondary" : "ghost"}
                size="sm"
                className="h-7 rounded-md px-3 text-[11px]"
                onClick={() => setStream("out")}
              >
                <span className="mr-1.5 size-1.5 rounded-full bg-emerald-400" />
                stdout
              </Button>
              <Button
                type="button"
                variant={stream === "err" ? "secondary" : "ghost"}
                size="sm"
                className="h-7 rounded-md px-3 text-[11px]"
                onClick={() => setStream("err")}
              >
                <span className="mr-1.5 size-1.5 rounded-full bg-red-400" />
                stderr
              </Button>
            </div>
            {logsQuery.isFetching ? (
              <Badge variant="outline" className="ml-auto gap-1.5 text-[10px]">
                <RefreshCw className="size-3 animate-spin" /> syncing
              </Badge>
            ) : null}
          </div>
          {logsQuery.error ? (
            <Card className="rounded-xl border-red-500/20 bg-red-500/5">
              <CardContent className="p-4 text-xs text-red-700 dark:text-red-300">
                Log data is temporarily unavailable. Existing filters are
                preserved while the connection recovers.
              </CardContent>
            </Card>
          ) : null}
          <Pm2LogViewer
            key={filterKey}
            serverId={serverId}
            input={{
              ...(app !== "all" ? { app } : {}),
              ...(stream !== "all" ? { stream } : {}),
            }}
            liveData={logs}
          />
        </div>
      )}
    </div>
  );
}
