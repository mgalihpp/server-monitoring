import {
  Activity,
  Clock3,
  Cpu,
  MemoryStick,
  RotateCcw,
  ServerCrash,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { formatBytes, formatDuration } from "@/features/server/lib/status";
import type { RouterOutputs } from "@/lib/trpc/client";

type Process = RouterOutputs["pm2"]["processes"][number];

const statusClass: Record<string, string> = {
  online:
    "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  stopped: "border-zinc-400/30 bg-zinc-400/10 text-zinc-600 dark:text-zinc-300",
  errored: "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300",
  launching:
    "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
};

function Metric({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Cpu;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <Icon className="size-3.5 text-muted-foreground" />
      <span className="text-muted-foreground">{label}</span>
      <span className="ml-auto font-mono text-foreground">{value}</span>
    </div>
  );
}

export function Pm2Processes({ processes }: { processes: Process[] }) {
  if (!processes.length) {
    return (
      <Card className="overflow-hidden rounded-2xl border-dashed border-border/80 bg-card/60">
        <CardContent className="flex min-h-72 flex-col items-center justify-center px-6 text-center">
          <span className="mb-5 flex size-14 items-center justify-center rounded-2xl border border-amber-500/20 bg-amber-500/10 text-amber-600 dark:text-amber-300">
            <ServerCrash className="size-7" />
          </span>
          <h3 className="text-lg font-semibold tracking-tight">
            PM2 not detected
          </h3>
          <p className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
            No process snapshot has reached this server yet. Check that PM2 is
            installed for the agent user and redeploy the collector.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      <div className="hidden overflow-hidden rounded-2xl border border-border/70 bg-card/70 shadow-sm md:block">
        <div className="grid grid-cols-[minmax(13rem,1.5fr)_5rem_8rem_7rem_7rem_7rem] items-center gap-4 border-b border-border/60 bg-muted/30 px-5 py-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          <span>Application</span>
          <span>PM ID</span>
          <span>Status</span>
          <span>Restarts</span>
          <span>CPU</span>
          <span>Memory</span>
        </div>
        {processes.map((process, index) => (
          <div
            key={process.app}
            className="grid grid-cols-[minmax(13rem,1.5fr)_5rem_8rem_7rem_7rem_7rem] items-center gap-4 border-b border-border/50 px-5 py-4 transition-colors last:border-0 hover:bg-muted/20"
            style={{ animationDelay: `${index * 45}ms` }}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-3">
                <span
                  className={`size-2 rounded-full ${process.status === "online" ? "bg-emerald-400 shadow-[0_0_12px] shadow-emerald-400" : process.status === "errored" ? "bg-red-400" : "bg-amber-400"}`}
                />
                <span className="truncate font-medium">{process.app}</span>
              </div>
              <span className="ml-5 mt-1 block font-mono text-[10px] text-muted-foreground">
                PID {process.pid ?? "—"} · up{" "}
                {process.uptime ? formatDuration(process.uptime / 1000) : "—"}
              </span>
            </div>
            <span className="font-mono text-xs text-muted-foreground">
              {process.pmId}
            </span>
            <Badge
              variant="outline"
              className={`w-fit capitalize ${statusClass[process.status] ?? ""}`}
            >
              {process.status}
            </Badge>
            <span className="font-mono text-xs">{process.restarts}</span>
            <span className="font-mono text-xs">
              {process.cpu == null ? "—" : `${process.cpu.toFixed(1)}%`}
            </span>
            <span className="font-mono text-xs">
              {process.mem == null ? "—" : formatBytes(process.mem)}
            </span>
          </div>
        ))}
      </div>

      <div className="grid gap-3 md:hidden">
        {processes.map((process) => (
          <Card
            key={process.app}
            className="rounded-2xl border-border/70 bg-card/75"
          >
            <CardContent className="space-y-4 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={`mt-1 size-2.5 shrink-0 rounded-full ${process.status === "online" ? "bg-emerald-400 shadow-[0_0_12px] shadow-emerald-400" : process.status === "errored" ? "bg-red-400" : "bg-amber-400"}`}
                  />
                  <div className="min-w-0">
                    <h3 className="truncate font-semibold">{process.app}</h3>
                    <p className="mt-1 font-mono text-[10px] text-muted-foreground">
                      PM ID {process.pmId} · PID {process.pid ?? "—"}
                    </p>
                  </div>
                </div>
                <Badge
                  variant="outline"
                  className={`capitalize ${statusClass[process.status] ?? ""}`}
                >
                  {process.status}
                </Badge>
              </div>
              <div className="grid grid-cols-2 gap-3 rounded-xl bg-muted/30 p-3">
                <Metric
                  icon={RotateCcw}
                  label="Restarts"
                  value={String(process.restarts)}
                />
                <Metric
                  icon={Clock3}
                  label="Uptime"
                  value={
                    process.uptime ? formatDuration(process.uptime / 1000) : "—"
                  }
                />
                <Metric
                  icon={Cpu}
                  label="CPU"
                  value={
                    process.cpu == null ? "—" : `${process.cpu.toFixed(1)}%`
                  }
                />
                <Metric
                  icon={MemoryStick}
                  label="Memory"
                  value={process.mem == null ? "—" : formatBytes(process.mem)}
                />
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      <p className="flex items-center gap-2 px-1 text-[11px] text-muted-foreground">
        <Activity className="size-3.5 text-primary" /> Process snapshots refresh
        every 30 seconds.
      </p>
    </div>
  );
}
