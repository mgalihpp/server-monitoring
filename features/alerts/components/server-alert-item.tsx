"use client";

import {
  Activity,
  Bell,
  BellOff,
  Cpu,
  HardDrive,
  MemoryStick,
  Save,
} from "lucide-react";
import { useTransition } from "react";
import { type Control, Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import {
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { AlertHistory } from "@/features/alerts/components/alert-history";
import { StatusBadge } from "@/features/server/components/status-badge";
import { type RouterOutputs, trpc } from "@/lib/trpc/client";

type ServerAlertView = RouterOutputs["alerts"]["list"][number];
type ThresholdForm = {
  thresholdCpu: number;
  thresholdMem: number;
  thresholdDisk: number;
  enabled: boolean;
};

export function ServerAlertItem({ server }: { server: ServerAlertView }) {
  const updateConfig = trpc.alerts.updateConfig.useMutation();
  const utils = trpc.useUtils();
  const [isPending, startTransition] = useTransition();
  const { control, handleSubmit } = useForm<ThresholdForm>({
    defaultValues: {
      thresholdCpu: server.alertConfig?.thresholdCpu ?? 90,
      thresholdMem: server.alertConfig?.thresholdMem ?? 90,
      thresholdDisk: server.alertConfig?.thresholdDisk ?? 90,
      enabled: server.alertConfig?.enabled ?? true,
    },
  });

  const onSubmit = handleSubmit((values) => {
    startTransition(async () => {
      await updateConfig.mutateAsync({ serverId: server.id, ...values });
      await utils.alerts.list.invalidate();
      toast.success(`${server.name}: threshold saved.`);
    });
  });

  return (
    <AccordionItem
      value={server.id}
      className="overflow-hidden rounded-2xl border border-border/75 bg-card/60 px-4 shadow-sm transition-colors data-[state=open]:border-emerald-500/30 data-[state=open]:bg-card md:px-6"
    >
      <AccordionTrigger className="gap-4 py-5 no-underline hover:no-underline">
        <span className="flex min-w-0 flex-1 items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
            <Activity className="size-4" />
          </span>
          <span className="min-w-0 text-left">
            <span className="block truncate font-semibold tracking-tight">
              {server.name}
            </span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {server.alertConfig?.enabled === false
                ? "Protection paused"
                : `${server.openCount} active signals`}
            </span>
          </span>
          <StatusBadge status={server.status} />
        </span>
      </AccordionTrigger>
      <AccordionContent>
        <div className="grid gap-5 border-t border-border/60 pt-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
          <form
            onSubmit={onSubmit}
            className="rounded-2xl border border-border/70 bg-background/60 p-4 md:p-5"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-semibold">Threshold policy</p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  Send a signal when usage crosses the limit.
                </p>
              </div>
              <Controller
                control={control}
                name="enabled"
                render={({ field }) => (
                  <Switch
                    checked={field.value}
                    onCheckedChange={field.onChange}
                    aria-label="Enable alerting"
                  />
                )}
              />
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
              <ThresholdField
                control={control}
                name="thresholdCpu"
                label="CPU"
                icon={Cpu}
              />
              <ThresholdField
                control={control}
                name="thresholdMem"
                label="Memory"
                icon={MemoryStick}
              />
              <ThresholdField
                control={control}
                name="thresholdDisk"
                label="Disk"
                icon={HardDrive}
              />
            </div>
            <div className="mt-5 flex items-center justify-between gap-3 border-t border-border/60 pt-4">
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                {server.alertConfig?.enabled === false ? (
                  <BellOff className="size-3.5" />
                ) : (
                  <Bell className="size-3.5 text-emerald-600" />
                )}
                {server.alertConfig?.enabled === false
                  ? "Paused"
                  : "Telegram enabled"}
              </span>
              <Button
                type="submit"
                size="sm"
                disabled={isPending || updateConfig.isPending}
                className="rounded-lg"
              >
                <Save className="mr-1.5 size-3.5" />
                {isPending || updateConfig.isPending
                  ? "Saving..."
                  : "Save policy"}
              </Button>
            </div>
          </form>
          <AlertHistory serverId={server.id} />
        </div>
      </AccordionContent>
    </AccordionItem>
  );
}

function ThresholdField({
  control,
  name,
  label,
  icon: Icon,
}: {
  control: Control<ThresholdForm>;
  name: "thresholdCpu" | "thresholdMem" | "thresholdDisk";
  label: string;
  icon: typeof Cpu;
}) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <div className="space-y-2">
          <Label
            htmlFor={`${name}-${label}`}
            className="flex items-center gap-1.5 text-xs text-muted-foreground"
          >
            <Icon className="size-3.5" /> {label}
          </Label>
          <div className="relative">
            <Input
              id={`${name}-${label}`}
              type="number"
              min={0}
              max={100}
              value={field.value}
              onChange={(event) => field.onChange(Number(event.target.value))}
              className="h-10 rounded-xl pr-8 font-mono text-sm"
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
              %
            </span>
          </div>
        </div>
      )}
    />
  );
}
