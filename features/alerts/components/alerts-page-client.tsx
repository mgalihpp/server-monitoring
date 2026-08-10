"use client";

import { BellRing, ChevronRight, ShieldCheck, Siren } from "lucide-react";
import { Accordion } from "@/components/ui/accordion";
import { OpenAlertsBanner } from "@/features/alerts/components/open-alerts-banner";
import { ServerAlertItem } from "@/features/alerts/components/server-alert-item";
import { type RouterOutputs, trpc } from "@/lib/trpc/client";

type ServerAlertView = RouterOutputs["alerts"]["list"][number];
type OpenAlert = RouterOutputs["alerts"]["open"][number];

export function AlertsPageClient({
  initialServers,
  initialOpenAlerts,
}: {
  initialServers: ServerAlertView[];
  initialOpenAlerts: OpenAlert[];
}) {
  const serversQuery = trpc.alerts.list.useQuery(undefined, {
    initialData: initialServers,
    refetchInterval: 15_000,
  });
  const openQuery = trpc.alerts.open.useQuery(undefined, {
    initialData: initialOpenAlerts,
    refetchInterval: 15_000,
  });
  const servers = serversQuery.data ?? [];
  const openAlerts = openQuery.data ?? [];
  const enabledCount = servers.filter(
    (server) => server.alertConfig?.enabled ?? true,
  ).length;

  return (
    <div className="space-y-7 pb-8">
      <section className="relative overflow-hidden rounded-[2rem] border border-emerald-500/20 bg-[radial-gradient(circle_at_85%_10%,rgba(16,185,129,0.2),transparent_35%),linear-gradient(135deg,rgba(16,185,129,0.08),transparent_60%)] p-6 shadow-sm md:p-8">
        <div className="pointer-events-none absolute -bottom-20 -right-12 size-56 rounded-full border border-emerald-400/15" />
        <div className="pointer-events-none absolute -bottom-12 -right-4 size-36 rounded-full border border-emerald-400/10" />
        <div className="relative flex flex-col gap-7 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <div className="mb-4 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-emerald-700 dark:text-emerald-300">
              <span className="flex size-8 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10">
                <BellRing className="size-4" />
              </span>
              Signal center
            </div>
            <h1 className="text-3xl font-semibold tracking-[-0.055em] md:text-5xl">
              Alerts, without the noise.
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground md:text-base">
              Tetapkan batas aman per server. Agent mengevaluasi telemetry
              setiap 15 detik, lalu Telegram mengirim sinyal saat sesuatu
              berubah.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:min-w-[390px]">
            <SummaryStat
              icon={Siren}
              value={openAlerts.length}
              label="active"
              danger={openAlerts.length > 0}
            />
            <SummaryStat
              icon={ShieldCheck}
              value={enabledCount}
              label="protected"
            />
            <SummaryStat
              icon={BellRing}
              value={servers.length}
              label="servers"
            />
          </div>
        </div>
      </section>

      <OpenAlertsBanner openAlerts={openAlerts} />

      <div className="flex items-center justify-between gap-4 px-1">
        <div>
          <p className="text-sm font-semibold">Server policies</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Expand a server to tune thresholds and inspect its history.
          </p>
        </div>
        <span className="hidden items-center gap-1 text-xs text-muted-foreground sm:flex">
          Live updates <ChevronRight className="size-3" /> 15s
        </span>
      </div>

      {servers.length ? (
        <Accordion type="single" collapsible className="gap-3">
          {servers.map((server) => (
            <ServerAlertItem key={server.id} server={server} />
          ))}
        </Accordion>
      ) : (
        <div className="rounded-3xl border border-dashed border-border bg-card/40 px-6 py-16 text-center">
          <ShieldCheck className="mx-auto size-8 text-muted-foreground/50" />
          <p className="mt-3 font-medium">No servers connected yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Add a server to start protecting your infrastructure.
          </p>
        </div>
      )}
    </div>
  );
}

function SummaryStat({
  icon: Icon,
  value,
  label,
  danger = false,
}: {
  icon: typeof BellRing;
  value: number;
  label: string;
  danger?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-border/70 bg-background/55 p-3 backdrop-blur-sm">
      <Icon
        className={
          danger
            ? "size-4 text-red-500"
            : "size-4 text-emerald-600 dark:text-emerald-400"
        }
      />
      <div className="mt-2 flex items-baseline gap-1.5">
        <span className="text-2xl font-semibold tracking-tight">{value}</span>
        <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          {label}
        </span>
      </div>
    </div>
  );
}
