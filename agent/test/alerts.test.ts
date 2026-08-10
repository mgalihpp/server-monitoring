/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test";
import { createThresholdEvaluator } from "../src/alerts";
import type {
  AlertConfig,
  AlertType,
  MetricDb,
  MetricPayload,
} from "../src/types";

function makePayload(over: Partial<MetricPayload> = {}): MetricPayload {
  return {
    cpu: { usage: 10, load: [1, 1, 1], temp: null, perCore: [10] },
    memory: {
      total: 1,
      used: 0.5,
      usedPercent: 50,
      swap: 0,
      swapUsedPercent: 0,
    },
    disk: [
      { fs: "/dev/sda1", mount: "/", size: 100, used: 50, usePercent: 50 },
    ],
    network: {
      rxBytesPerSec: 0,
      txBytesPerSec: 0,
      connections: { tcp: 0, udp: 0 },
    },
    processes: [],
    uptime: 1,
    os: {
      hostname: "vps-01",
      distro: "Ubuntu",
      release: "24.04",
      arch: "x64",
      kernel: "6.8.0",
    },
    ...over,
  };
}

function makeConfig(over: Partial<AlertConfig> = {}): AlertConfig {
  return {
    serverId: "srv_1",
    thresholdCpu: 90,
    thresholdMem: 90,
    thresholdDisk: 90,
    enabled: true,
    ...over,
  };
}

function makeDb() {
  const alerts: Array<{ type: AlertType; value: number; threshold: number }> =
    [];
  const resolved: AlertType[] = [];
  const db: MetricDb = {
    insertAlert: async (d: {
      type: AlertType;
      value: number;
      threshold: number;
    }) => alerts.push(d),
    resolveAlert: async (type: AlertType) => resolved.push(type),
  } as unknown as MetricDb;
  return { db, alerts, resolved };
}

describe("createThresholdEvaluator", () => {
  test("inserts an alert when a threshold is breached", async () => {
    const { db, alerts } = makeDb();
    const ev = createThresholdEvaluator({
      serverId: "srv_1",
      getConfig: () => makeConfig({ thresholdCpu: 50 }),
      db,
    });
    await ev.evaluate(
      new Date(1_000_000_000_000),
      makePayload({ cpu: { ...makePayload().cpu, usage: 80 } }),
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toEqual({ type: "cpu", value: 80, threshold: 50 });
  });

  test("deduplicates while still breached (cooldown)", async () => {
    const { db, alerts } = makeDb();
    const ev = createThresholdEvaluator({
      serverId: "srv_1",
      getConfig: () => makeConfig({ thresholdCpu: 50 }),
      db,
      cooldownMs: 300_000,
    });
    const t0 = new Date(1_000_000_000_000);
    await ev.evaluate(
      t0,
      makePayload({ cpu: { ...makePayload().cpu, usage: 80 } }),
    );
    await ev.evaluate(
      new Date(t0.getTime() + 15_000),
      makePayload({ cpu: { ...makePayload().cpu, usage: 95 } }),
    );
    expect(alerts).toHaveLength(1);
  });

  test("re-triggers after cooldown elapses", async () => {
    const { db, alerts } = makeDb();
    const ev = createThresholdEvaluator({
      serverId: "srv_1",
      getConfig: () => makeConfig({ thresholdCpu: 50 }),
      db,
      cooldownMs: 60_000,
    });
    const t0 = new Date(1_000_000_000_000);
    await ev.evaluate(
      t0,
      makePayload({ cpu: { ...makePayload().cpu, usage: 80 } }),
    );
    await ev.evaluate(
      new Date(t0.getTime() + 120_000),
      makePayload({ cpu: { ...makePayload().cpu, usage: 81 } }),
    );
    expect(alerts).toHaveLength(2);
  });

  test("resolves an alert when back below threshold", async () => {
    const { db, alerts, resolved } = makeDb();
    const ev = createThresholdEvaluator({
      serverId: "srv_1",
      getConfig: () => makeConfig({ thresholdCpu: 50 }),
      db,
    });
    const t0 = new Date(1_000_000_000_000);
    await ev.evaluate(
      t0,
      makePayload({ cpu: { ...makePayload().cpu, usage: 80 } }),
    );
    await ev.evaluate(
      new Date(t0.getTime() + 15_000),
      makePayload({ cpu: { ...makePayload().cpu, usage: 10 } }),
    );
    expect(alerts).toHaveLength(1);
    expect(resolved).toEqual(["cpu"]);
  });

  test("does nothing when config disabled", async () => {
    const { db, alerts, resolved } = makeDb();
    const ev = createThresholdEvaluator({
      serverId: "srv_1",
      getConfig: () => makeConfig({ thresholdCpu: 50, enabled: false }),
      db,
    });
    await ev.evaluate(
      new Date(1_000_000_000_000),
      makePayload({ cpu: { ...makePayload().cpu, usage: 99 } }),
    );
    expect(alerts).toHaveLength(0);
    expect(resolved).toHaveLength(0);
  });

  test("checks memory and disk thresholds", async () => {
    const { db, alerts } = makeDb();
    const ev = createThresholdEvaluator({
      serverId: "srv_1",
      getConfig: () => makeConfig({ thresholdMem: 70, thresholdDisk: 80 }),
      db,
    });
    await ev.evaluate(
      new Date(1_000_000_000_000),
      makePayload({
        memory: { ...makePayload().memory, usedPercent: 85 },
        disk: [{ fs: "/", mount: "/", size: 1, used: 1, usePercent: 90 }],
      }),
    );
    expect(alerts).toEqual([
      { type: "memory", value: 85, threshold: 70 },
      { type: "disk", value: 90, threshold: 80 },
    ]);
  });
});
