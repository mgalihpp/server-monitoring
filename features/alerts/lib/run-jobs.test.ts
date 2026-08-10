/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test";
import { type AlertsJobDb, computeTransitions, runAlertsJob } from "./run-jobs";
import type { AlertRow, ServerRow } from "./types";

function makeServer(over: Partial<ServerRow>): ServerRow {
  return {
    id: "srv_1",
    name: "vps-01",
    status: "active",
    lastSeenAt: new Date(),
    ...over,
  };
}

function makeDb(): {
  db: AlertsJobDb;
  alerts: AlertRow[];
  notified: string[];
  statuses: Record<string, string>;
} {
  const alerts: AlertRow[] = [];
  const notified: string[] = [];
  const statuses: Record<string, string> = {};
  return {
    alerts,
    notified,
    statuses,
    db: {
      listServers: async () => [],
      setStatus: async (serverId, status) => {
        statuses[serverId] = status;
        return undefined;
      },
      insertAlert: async (doc) => {
        alerts.push(doc);
      },
      listUnnotifiedAlerts: async () =>
        alerts.filter((alert) => !alert.notified),
      markNotified: async (ids) => {
        notified.push(...ids);
        for (const alert of alerts) {
          if (ids.includes(alert.id)) alert.notified = true;
        }
      },
    },
  };
}

describe("computeTransitions", () => {
  const now = new Date("2026-08-10T00:10:00Z");

  test("flags stale active server offline", () => {
    expect(
      computeTransitions(
        [makeServer({ lastSeenAt: new Date("2026-08-10T00:00:00Z") })],
        now,
      ),
    ).toEqual([{ serverId: "srv_1", serverName: "vps-01", type: "offline" }]);
  });

  test("flags offline server online when heartbeat resumes", () => {
    expect(
      computeTransitions(
        [
          makeServer({
            status: "offline",
            lastSeenAt: new Date("2026-08-10T00:09:00Z"),
          }),
        ],
        now,
      ),
    ).toEqual([{ serverId: "srv_1", serverName: "vps-01", type: "online" }]);
  });

  test("does not repeat an offline transition", () => {
    expect(
      computeTransitions(
        [
          makeServer({
            status: "offline",
            lastSeenAt: new Date("2026-08-10T00:00:00Z"),
          }),
        ],
        now,
      ),
    ).toEqual([]);
  });
});

describe("runAlertsJob", () => {
  const now = new Date("2026-08-10T00:10:00Z");

  test("sends one offline notification and avoids repeating it", async () => {
    const { db, alerts, statuses } = makeDb();
    db.listServers = async () => [
      makeServer({ lastSeenAt: new Date("2026-08-10T00:00:00Z") }),
    ];
    const sent: string[] = [];
    const send = async (text: string) => {
      sent.push(text);
      return true;
    };
    const result = await runAlertsJob(db, send, now);
    expect(result).toEqual({ notificationsSent: 1, offlineTransitions: 1 });
    expect(statuses.srv_1).toBe("offline");
    expect(alerts).toHaveLength(1);
    expect(sent).toEqual(["📡 vps-01 offline — tidak ada heartbeat."]);
  });

  test("only marks threshold alerts after Telegram succeeds", async () => {
    const { db, notified } = makeDb();
    db.listServers = async () => [makeServer({})];
    db.listUnnotifiedAlerts = async () => [
      {
        id: "a1",
        serverId: "srv_1",
        type: "cpu",
        status: "triggered",
        value: 95,
        threshold: 90,
        notified: false,
      },
    ];
    const result = await runAlertsJob(db, async () => false, now);
    expect(result.notificationsSent).toBe(0);
    expect(notified).toEqual([]);
  });
});
