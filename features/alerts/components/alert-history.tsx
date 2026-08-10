"use client";

import { History, Inbox } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { trpc } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";

const labels: Record<string, string> = {
  cpu: "CPU",
  memory: "Memory",
  disk: "Disk",
  offline: "Offline",
  online: "Online",
};

export function AlertHistory({ serverId }: { serverId: string }) {
  const historyQuery = trpc.alerts.history.useQuery(
    { serverId, limit: 50 },
    { refetchInterval: 15_000 },
  );
  const alerts = historyQuery.data ?? [];
  return (
    <section className="min-w-0 rounded-2xl border border-border/70 bg-background/40 p-4 md:p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-lg bg-muted text-muted-foreground">
            <History className="size-4" />
          </span>
          <div>
            <p className="text-sm font-semibold">Signal history</p>
            <p className="text-xs text-muted-foreground">Latest 50 events</p>
          </div>
        </div>
        {alerts.length > 0 && (
          <span className="font-mono text-[10px] text-muted-foreground">
            {alerts.length.toString().padStart(2, "0")}
          </span>
        )}
      </div>
      {alerts.length ? (
        <div className="max-h-[22rem] overflow-x-auto overflow-y-auto rounded-xl border border-border/60">
          <Table>
            <TableHeader>
              <TableRow className="sticky top-0 z-10 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
                <TableHead>Signal</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">When</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {alerts.map((alert) => (
                <TableRow key={alert.id}>
                  <TableCell>
                    <span className="font-medium">
                      {labels[alert.type] ?? alert.type}
                    </span>
                    {alert.type !== "offline" && alert.type !== "online" && (
                      <span className="ml-2 font-mono text-[10px] text-muted-foreground">
                        {alert.value.toFixed(1)} / {alert.threshold.toFixed(0)}%
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-[10px] capitalize",
                        alert.status === "triggered"
                          ? "border-red-500/25 bg-red-500/10 text-red-700 dark:text-red-300"
                          : "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
                      )}
                    >
                      {alert.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right text-xs text-muted-foreground">
                    {new Date(alert.createdAt).toLocaleString([], {
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/70 px-4 py-8 text-center">
          <Inbox className="size-5 text-muted-foreground/50" />
          <p className="mt-2 text-xs font-medium">No signals recorded</p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Events will appear here when thresholds change.
          </p>
        </div>
      )}
    </section>
  );
}
