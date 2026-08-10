import { ListFilter } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { MetricProcess } from "@/features/server/lib/metrics";

export function TopProcesses({ processes }: { processes: MetricProcess[] }) {
  if (!processes.length) return null;
  return (
    <Card className="overflow-hidden rounded-2xl border-border/70 bg-card/80">
      <CardHeader className="flex flex-row items-center justify-between pb-3 pt-5">
        <CardTitle className="flex items-center gap-2 text-sm font-medium">
          <ListFilter className="size-4 text-emerald-700 dark:text-emerald-300" />
          Top processes
        </CardTitle>
        <span className="text-xs text-muted-foreground">sorted by CPU</span>
      </CardHeader>
      <CardContent className="px-0 pb-2">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6">PID</TableHead>
              <TableHead>Process</TableHead>
              <TableHead className="text-right">CPU</TableHead>
              <TableHead className="pr-6 text-right">Memory</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {processes.map((process) => (
              <TableRow key={process.pid}>
                <TableCell className="pl-6 font-mono text-xs text-muted-foreground">
                  {process.pid}
                </TableCell>
                <TableCell className="font-medium">
                  {process.name || "unknown"}
                </TableCell>
                <TableCell className="text-right font-mono text-xs">
                  {process.cpu.toFixed(1)}%
                </TableCell>
                <TableCell className="pr-6 text-right font-mono text-xs">
                  {process.mem.toFixed(1)}%
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
