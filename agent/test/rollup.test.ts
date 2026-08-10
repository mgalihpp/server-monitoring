/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test";
import { createRollupAccumulator } from "../src/rollup";
import type { MetricDb, MetricPayload, RollupDoc } from "../src/types";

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
      rxBytesPerSec: 100,
      txBytesPerSec: 200,
      connections: { tcp: 1, udp: 0 },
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

function makeDb() {
  const inserted: RollupDoc[] = [];
  const db: MetricDb = {
    insertRollup: async (doc: RollupDoc) => {
      inserted.push(doc);
    },
  } as unknown as MetricDb;
  return { db, inserted };
}

describe("createRollupAccumulator", () => {
  test("flushes after window closes with averages and maxes", async () => {
    const { db, inserted } = makeDb();
    const acc = createRollupAccumulator({
      bucket: "1m",
      windowMs: 60_000,
      serverId: "srv_1",
      db,
    });

    const t0 = new Date(1_000_000_000_000);
    await acc.add(
      t0,
      makePayload({
        cpu: { ...makePayload().cpu, usage: 10 },
        memory: { ...makePayload().memory, usedPercent: 50 },
      }),
    );
    await acc.add(
      new Date(t0.getTime() + 15_000),
      makePayload({
        cpu: { ...makePayload().cpu, usage: 90 },
        memory: { ...makePayload().memory, usedPercent: 80 },
      }),
    );
    const doc = await acc.add(
      new Date(t0.getTime() + 60_000),
      makePayload({
        cpu: { ...makePayload().cpu, usage: 80 },
        memory: { ...makePayload().memory, usedPercent: 70 },
      }),
    );

    expect(doc).not.toBeNull();
    expect(inserted).toHaveLength(1);
    const d = inserted[0];
    expect(d.bucket).toBe("1m");
    expect(d.serverId).toBe("srv_1");
    expect(d.startAt.getTime()).toBe(t0.getTime());
    expect(d.avgCpu).toBeCloseTo((10 + 90 + 80) / 3, 5);
    expect(d.avgMem).toBeCloseTo((50 + 80 + 70) / 3, 5);
    expect(d.maxCpu).toBe(90);
    expect(d.maxMem).toBe(80);
    expect(d.avgDisk).toBe(50);
    expect(d.netRx).toBe(100);
    expect(d.netTx).toBe(200);
  });

  test("starts a new window after a flush", async () => {
    const { db, inserted } = makeDb();
    const acc = createRollupAccumulator({
      bucket: "5m",
      windowMs: 300_000,
      serverId: "srv_1",
      db,
    });
    const t0 = new Date(2_000_000_000_000);
    await acc.add(t0, makePayload());
    await acc.add(new Date(t0.getTime() + 300_000), makePayload());
    expect(inserted).toHaveLength(1);

    const second = await acc.add(
      new Date(t0.getTime() + 600_000),
      makePayload(),
    );
    expect(inserted).toHaveLength(2);
    expect(second).not.toBeNull();
    expect(second?.startAt.getTime()).toBe(t0.getTime() + 300_000);
  });

  test("does not flush before the window closes", async () => {
    const { db, inserted } = makeDb();
    const acc = createRollupAccumulator({
      bucket: "1m",
      windowMs: 60_000,
      serverId: "srv_1",
      db,
    });
    await acc.add(new Date(3_000_000_000_000), makePayload());
    await acc.add(new Date(3_000_000_000_000 + 59_000), makePayload());
    expect(inserted).toHaveLength(0);
  });
});
