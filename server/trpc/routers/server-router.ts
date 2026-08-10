import { z } from "zod";
import { parseMetric } from "@/features/server/lib/metrics";
import { serverStatus } from "@/features/server/lib/status";
import { createTRPCRouter, protectedProcedure } from "@/server/trpc/trpc";
import { requireOwnedServer } from "./ownership";

export const serverRouter = createTRPCRouter({
  list: protectedProcedure.query(async ({ ctx }) => {
    const servers = await ctx.prisma.server.findMany({
      where: { userId: ctx.session.user.id },
      orderBy: { createdAt: "asc" },
    });
    const latestMetrics = servers.length
      ? await ctx.prisma.metric.findMany({
          where: { serverId: { in: servers.map((server) => server.id) } },
          orderBy: { ts: "desc" },
          distinct: ["serverId"],
        })
      : [];
    const latestByServer = new Map(
      latestMetrics.map((metric) => [metric.serverId, metric]),
    );
    const now = new Date();
    return servers.map((server) => ({
      id: server.id,
      name: server.name,
      hostname: server.hostname,
      status: serverStatus(server.lastSeenAt, now),
      lastSeenAt: server.lastSeenAt,
      createdAt: server.createdAt,
      latest: parseMetric(latestByServer.get(server.id)?.payload),
    }));
  }),
  detail: protectedProcedure
    .input(z.object({ serverId: z.string().min(1) }))
    .query(async ({ ctx, input }) => {
      const server = await requireOwnedServer(ctx, input.serverId);
      const [alertConfig, latest] = await Promise.all([
        ctx.prisma.alertConfig.findUnique({ where: { serverId: server.id } }),
        ctx.prisma.metric.findFirst({
          where: { serverId: server.id },
          orderBy: { ts: "desc" },
        }),
      ]);
      return {
        id: server.id,
        name: server.name,
        ipAddress: server.ipAddress,
        hostname: server.hostname,
        osInfo: server.osInfo,
        status: serverStatus(server.lastSeenAt),
        lastSeenAt: server.lastSeenAt,
        createdAt: server.createdAt,
        alertConfig,
        latest: parseMetric(latest?.payload),
      };
    }),
});
