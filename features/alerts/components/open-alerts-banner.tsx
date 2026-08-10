"use client";

import { AlertTriangle, CheckCircle2, ExternalLink } from "lucide-react";
import type { RouterOutputs } from "@/lib/trpc/client";

type OpenAlert = RouterOutputs["alerts"]["open"][number];

export function OpenAlertsBanner({ openAlerts }: { openAlerts: OpenAlert[] }) {
  if (!openAlerts.length) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3.5 text-sm text-emerald-700 dark:text-emerald-300">
        <CheckCircle2 className="size-4 shrink-0" />
        <span>
          <strong className="font-semibold">All clear.</strong> Semua server
          dalam kondisi normal.
        </span>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-red-500/25 bg-red-500/10 px-4 py-3.5 text-sm text-red-700 dark:text-red-300">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-3">
          <span className="font-semibold">
            {openAlerts.length} active signal
            {openAlerts.length === 1 ? "" : "s"}
          </span>
          <ExternalLink className="size-3.5 opacity-50" />
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {openAlerts.slice(0, 5).map((alert) => (
            <span
              key={alert.id}
              className="rounded-lg border border-red-500/15 bg-background/30 px-2 py-1 text-xs"
            >
              {alert.serverName} · {alert.type} · {alert.value.toFixed(1)}%
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
