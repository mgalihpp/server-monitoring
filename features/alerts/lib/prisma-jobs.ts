import type { PrismaClient } from "@prisma/client";
import { parseMetric } from "@/features/server/lib/metrics";
import { serverStatus } from "@/features/server/lib/status";
import type { AlertsJobDb, DigestJobDb } from "./run-jobs";
import type { AlertKind } from "./types";

export function prismaAlertsDb(prisma: PrismaClient): AlertsJobDb {
  return {
    async listServers() {
      const servers = await prisma.server.findMany();
      return servers.map((server) => ({
        id: server.id,
        name: server.name,
        status: server.status,
        lastSeenAt: server.lastSeenAt,
      }));
    },
    async setStatus(serverId, status) {
      await prisma.server.update({ where: { id: serverId }, data: { status } });
    },
    async insertAlert(doc) {
      await prisma.alert.create({ data: doc });
    },
    async listUnnotifiedAlerts() {
      const alerts = await prisma.alert.findMany({
        where: { notified: { not: true } },
      });
      return alerts.map((alert) => ({
        id: alert.id,
        serverId: alert.serverId,
        type: alert.type as AlertKind,
        status: alert.status as "triggered" | "resolved",
        value: alert.value,
        threshold: alert.threshold,
        notified: alert.notified,
      }));
    },
    async markNotified(_alertIds, cutoff) {
      await prisma.$runCommandRaw({
        update: "alert",
        updates: [
          {
            q: {
              notified: { $ne: true },
              $expr: { $lte: ["$createdAt", { $toDate: cutoff }] },
            },
            u: { $set: { notified: true } },
            multi: true,
          },
        ],
      });
    },
  };
}

export function prismaDigestDb(prisma: PrismaClient): DigestJobDb {
  return {
    async listDigestServers() {
      const servers = await prisma.server.findMany();
      const serverIds = servers.map((server) => server.id);
      const [latestMetrics, openAlerts] = await Promise.all([
        serverIds.length
          ? prisma.metric.findMany({
              where: { serverId: { in: serverIds } },
              orderBy: { ts: "desc" },
              distinct: ["serverId"],
            })
          : [],
        serverIds.length
          ? prisma.alert.findMany({
              where: { serverId: { in: serverIds }, status: "triggered" },
            })
          : [],
      ]);
      const metricByServer = new Map(
        latestMetrics.map((metric) => [
          metric.serverId,
          parseMetric(metric.payload),
        ]),
      );
      const openByServer = new Map<string, number>();
      for (const alert of openAlerts) {
        openByServer.set(
          alert.serverId,
          (openByServer.get(alert.serverId) ?? 0) + 1,
        );
      }
      return servers.map((server) => {
        const latest = metricByServer.get(server.id);
        return {
          name: server.name,
          status: serverStatus(server.lastSeenAt),
          cpu: latest?.cpuUsage ?? null,
          mem: latest?.memUsedPercent ?? null,
          disk: latest?.diskMax ?? null,
          openCount: openByServer.get(server.id) ?? 0,
        };
      });
    },
  };
}
