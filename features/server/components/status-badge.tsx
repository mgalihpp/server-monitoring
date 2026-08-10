import { Badge } from "@/components/ui/badge";
import type { ServerStatus } from "@/features/server/lib/status";
import { cn } from "@/lib/utils";

const STATUS_STYLES: Record<ServerStatus, string> = {
  online:
    "border-emerald-400/20 bg-emerald-400/10 text-emerald-700 dark:text-emerald-300",
  stale:
    "border-amber-400/20 bg-amber-400/10 text-amber-700 dark:text-amber-300",
  offline: "border-zinc-400/20 bg-zinc-400/10 text-zinc-600 dark:text-zinc-400",
};

export function StatusBadge({ status }: { status: ServerStatus }) {
  return (
    <Badge
      variant="outline"
      className={cn("gap-1.5 capitalize", STATUS_STYLES[status])}
    >
      <span className="size-1.5 rounded-full bg-current" />
      {status}
    </Badge>
  );
}
