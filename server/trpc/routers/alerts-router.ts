import { randomUUID } from "node:crypto";
import { z } from "zod";
import { serverStatus } from "@/features/server/lib/status";
import { createTRPCRouter, protectedProcedure } from "@/server/trpc/trpc";
import { requireOwnedServer } from "./ownership";

const thresholdInput = z.number().min(0).max(100).optional();

export const alertsRouter = createTRPCRouter({
  list: protectedProcedure.query(async ({ ctx }) => {
    const servers = await ctx.prisma.server.findMany({
      where: { userId: ctx.session.user.id },
      orderBy: { createdAt: "asc" },
    });
    const serverIds = servers.map((server) => server.id);
    const [configs, openAlerts] = await Promise.all([
      serverIds.length
        ? ctx.prisma.alertConfig.findMany({
            where: { serverId: { in: serverIds } },
          })
        : Promise.resolve([]),
      serverIds.length
        ? ctx.prisma.alert.findMany({
            where: { serverId: { in: serverIds }, status: "triggered" },
          })
        : Promise.resolve([]),
    ]);
    const configByServer = new Map(
      configs.map((config) => [config.serverId, config]),
    );
    const openByServer = new Map<string, number>();
    for (const alert of openAlerts) {
      openByServer.set(
        alert.serverId,
        (openByServer.get(alert.serverId) ?? 0) + 1,
      );
    }
    return servers.map((server) => ({
      id: server.id,
      name: server.name,
      status: serverStatus(server.lastSeenAt),
      openCount: openByServer.get(server.id) ?? 0,
      alertConfig: configByServer.get(server.id) ?? null,
    }));
  }),

  updateConfig: protectedProcedure
    .input(
      z.object({
        serverId: z.string().min(1),
        thresholdCpu: thresholdInput,
        thresholdMem: thresholdInput,
        thresholdDisk: thresholdInput,
        enabled: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const server = await requireOwnedServer(ctx, input.serverId);
      return ctx.prisma.alertConfig.upsert({
        where: { serverId: server.id },
        create: {
          id: randomUUID(),
          serverId: server.id,
          thresholdCpu: input.thresholdCpu ?? 90,
          thresholdMem: input.thresholdMem ?? 90,
          thresholdDisk: input.thresholdDisk ?? 90,
          enabled: input.enabled ?? true,
        },
        update: {
          ...(input.thresholdCpu != null
            ? { thresholdCpu: input.thresholdCpu }
            : {}),
          ...(input.thresholdMem != null
            ? { thresholdMem: input.thresholdMem }
            : {}),
          ...(input.thresholdDisk != null
            ? { thresholdDisk: input.thresholdDisk }
            : {}),
          ...(input.enabled != null ? { enabled: input.enabled } : {}),
        },
      });
    }),

  history: protectedProcedure
    .input(
      z.object({
        serverId: z.string().min(1),
        limit: z.number().int().min(1).max(200).default(50),
      }),
    )
    .query(async ({ ctx, input }) => {
      const server = await requireOwnedServer(ctx, input.serverId);
      return ctx.prisma.alert.findMany({
        where: { serverId: server.id },
        orderBy: { createdAt: "desc" },
        take: input.limit,
      });
    }),

  open: protectedProcedure.query(async ({ ctx }) => {
    const servers = await ctx.prisma.server.findMany({
      where: { userId: ctx.session.user.id },
    });
    const serverIds = servers.map((server) => server.id);
    if (!serverIds.length) return [];
    const alerts = await ctx.prisma.alert.findMany({
      where: { serverId: { in: serverIds }, status: "triggered" },
      orderBy: { createdAt: "desc" },
    });
    const nameById = new Map(servers.map((server) => [server.id, server.name]));
    return alerts.map((alert) => ({
      id: alert.id,
      serverId: alert.serverId,
      serverName: nameById.get(alert.serverId) ?? alert.serverId,
      type: alert.type,
      value: alert.value,
      threshold: alert.threshold,
      createdAt: alert.createdAt,
    }));
  }),
});
