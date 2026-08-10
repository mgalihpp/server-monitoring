import { z } from "zod";
import { parseMetric } from "@/features/server/lib/metrics";
import { createTRPCRouter, protectedProcedure } from "@/server/trpc/trpc";
import { requireOwnedServer } from "./ownership";

export const rangeSchema = z.enum(["1h", "6h", "24h"]);
export type Range = z.infer<typeof rangeSchema>;
const RANGE_HOURS: Record<Range, number> = { "1h": 1, "6h": 6, "24h": 24 };
const RANGE_BUCKET: Record<Range, "1m" | "5m"> = {
  "1h": "1m",
  "6h": "5m",
  "24h": "5m",
};

export const metricsRouter = createTRPCRouter({
  latest: protectedProcedure
    .input(z.object({ serverId: z.string().min(1) }))
    .query(async ({ ctx, input }) => {
      await requireOwnedServer(ctx, input.serverId);
      const latest = await ctx.prisma.metric.findFirst({
        where: { serverId: input.serverId },
        orderBy: { ts: "desc" },
      });
      return parseMetric(latest?.payload);
    }),
  series: protectedProcedure
    .input(z.object({ serverId: z.string().min(1), range: rangeSchema }))
    .query(async ({ ctx, input }) => {
      await requireOwnedServer(ctx, input.serverId);
      const cutoff = new Date(
        Date.now() - RANGE_HOURS[input.range] * 3600 * 1000,
      );
      const bucket = RANGE_BUCKET[input.range];
      let rows = await ctx.prisma.metricRollup.findMany({
        where: { serverId: input.serverId, bucket, startAt: { gte: cutoff } },
        orderBy: { startAt: "asc" },
      });
      if (!rows.length) {
        rows = await ctx.prisma.metricRollup.findMany({
          where: {
            serverId: input.serverId,
            bucket: bucket === "1m" ? "5m" : "1m",
            startAt: { gte: cutoff },
          },
          orderBy: { startAt: "asc" },
        });
      }
      return rows.map((row) => ({
        ts: row.startAt,
        cpu: row.avgCpu,
        mem: row.avgMem,
        disk: row.avgDisk,
        netRx: row.netRx,
        netTx: row.netTx,
      }));
    }),
});
