import { randomUUID } from "node:crypto";
import { OFFLINE_AFTER_MS } from "./constants";
import {
  type DigestServer,
  formatAlertMessage,
  formatDigest,
  formatOfflineMessage,
  formatOnlineMessage,
} from "./formatters";
import type { AlertRow, InsertAlertDoc, SendMessage, ServerRow } from "./types";

export interface Transition {
  serverId: string;
  serverName: string;
  type: "offline" | "online";
}

export function computeTransitions(
  servers: ServerRow[],
  now: Date,
): Transition[] {
  const transitions: Transition[] = [];
  for (const server of servers) {
    const elapsedMs = server.lastSeenAt
      ? now.getTime() - server.lastSeenAt.getTime()
      : Number.POSITIVE_INFINITY;
    if (elapsedMs > OFFLINE_AFTER_MS && server.status !== "offline") {
      transitions.push({
        serverId: server.id,
        serverName: server.name,
        type: "offline",
      });
      continue;
    }
    if (elapsedMs <= OFFLINE_AFTER_MS && server.status === "offline") {
      transitions.push({
        serverId: server.id,
        serverName: server.name,
        type: "online",
      });
    }
  }
  return transitions;
}

export interface AlertsJobDb {
  listServers(): Promise<ServerRow[]>;
  setStatus(serverId: string, status: "active" | "offline"): Promise<void>;
  insertAlert(doc: InsertAlertDoc): Promise<void>;
  listUnnotifiedAlerts(): Promise<AlertRow[]>;
  markNotified(alertIds: string[], cutoff: Date): Promise<void>;
}

export interface AlertsJobResult {
  notificationsSent: number;
  offlineTransitions: number;
}

export async function runAlertsJob(
  db: AlertsJobDb,
  send: SendMessage,
  now: Date,
): Promise<AlertsJobResult> {
  const servers = await db.listServers();
  const transitions = computeTransitions(servers, now);
  let notificationsSent = 0;

  for (const transition of transitions) {
    await db.setStatus(
      transition.serverId,
      transition.type === "offline" ? "offline" : "active",
    );
    const sent = await send(
      transition.type === "offline"
        ? formatOfflineMessage(transition.serverName)
        : formatOnlineMessage(transition.serverName),
    );
    if (sent) notificationsSent += 1;
    await db.insertAlert({
      id: randomUUID(),
      serverId: transition.serverId,
      type: transition.type,
      status: transition.type === "offline" ? "triggered" : "resolved",
      value: 0,
      threshold: 0,
      notified: true,
    });
  }

  const serverNameById = new Map(
    servers.map((server) => [server.id, server.name]),
  );
  const alerts = await db.listUnnotifiedAlerts();
  const notifiedIds: string[] = [];
  for (const alert of alerts) {
    const sent = await send(
      formatAlertMessage({
        serverName: serverNameById.get(alert.serverId) ?? alert.serverId,
        type: alert.type,
        status: alert.status,
        value: alert.value,
        threshold: alert.threshold,
      }),
    );
    if (sent) {
      notificationsSent += 1;
      notifiedIds.push(alert.id);
    }
  }
  if (notifiedIds.length) await db.markNotified(notifiedIds, now);
  return { notificationsSent, offlineTransitions: transitions.length };
}

export interface DigestJobDb {
  listDigestServers(): Promise<DigestServer[]>;
}

export interface DigestJobResult {
  digestSent: boolean;
}

export async function runDigestJob(
  db: DigestJobDb,
  send: SendMessage,
  now: Date,
): Promise<DigestJobResult> {
  const servers = await db.listDigestServers();
  return { digestSent: await send(formatDigest(servers, now)) };
}
