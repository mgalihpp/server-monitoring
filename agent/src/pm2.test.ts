/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPm2Collector, parsePm2List } from "./pm2";
import type {
  AlertConfig,
  MetricDb,
  MetricPayload,
  Pm2LogDoc,
  Pm2LogState,
  Pm2ProcessDoc,
  RollupDoc,
} from "./types";

function fakeDb() {
  const inserted: Pm2LogDoc[] = [];
  const processes: Pm2ProcessDoc[] = [];
  let offsets: Pm2LogState = {};
  const db: MetricDb = {
    connect: async () => {},
    close: async () => {},
    registerServer: async () => {},
    insertMetric: async (_doc: { ts: Date; payload: MetricPayload }) => {},
    insertRollup: async (_doc: RollupDoc) => {},
    fetchAlertConfig: async (): Promise<AlertConfig> => ({
      serverId: "server",
      thresholdCpu: 90,
      thresholdMem: 90,
      thresholdDisk: 90,
      enabled: true,
    }),
    insertAlert: async () => {},
    resolveAlert: async () => {},
    updateHeartbeat: async () => {},
    upsertPm2Process: async (doc) => {
      processes.push(doc);
    },
    removePm2Processes: async () => {},
    getPm2LogState: async () => offsets,
    savePm2LogState: async (next) => {
      offsets = structuredClone(next);
    },
    insertPm2Logs: async (docs) => {
      inserted.push(...docs);
    },
  };
  return {
    db,
    inserted,
    processes,
    getOffsets: () => offsets,
    setOffsets: (next: Pm2LogState) => {
      offsets = next;
    },
  };
}

describe("parsePm2List", () => {
  test("parses process fields and defaults missing values", () => {
    const rows = parsePm2List(
      JSON.stringify([
        {
          name: "web",
          pm_id: 2,
          pid: 123,
          pm2_env: {
            status: "online",
            restart_time: 4,
            pm_uptime: 1_700_000_000_000,
            pm_out_log_path: "/tmp/web-out.log",
            pm_err_log_path: "/tmp/web-error.log",
          },
          monit: { cpu: 2.5, memory: 1024 },
        },
        { name: "stopped", pm_id: 3, pm2_env: { status: "stopped" } },
        { name: "errored", pm_id: 4, pm2_env: { status: "errored" } },
      ]),
    );
    expect(rows[0]?.process).toEqual({
      app: "web",
      pmId: 2,
      pid: 123,
      status: "online",
      restarts: 4,
      uptime: 1_700_000_000_000,
      cpu: 2.5,
      mem: 1024,
    });
    expect(rows[1]?.process.pid).toBeNull();
    expect(rows[1]?.process.restarts).toBe(0);
    expect(rows[2]?.process.status).toBe("errored");
  });
});

describe("createPm2Collector", () => {
  test("tails complete lines and resumes from the saved offset", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vpsentinel-pm2-"));
    const outPath = join(dir, "web-out.log");
    const errPath = join(dir, "web-error.log");
    await writeFile(outPath, "first\n");
    await writeFile(errPath, "");
    const fake = fakeDb();
    const collector = createPm2Collector({
      serverId: "server",
      db: fake.db,
      processIntervalMs: 10_000,
      logIntervalMs: 10_000,
      maxLinesPerPoll: 200,
      pm2Bin: "pm2",
      execFile: async () => ({
        stdout: JSON.stringify([
          {
            name: "web",
            pm_id: 1,
            pm2_env: {
              status: "online",
              pm_out_log_path: outPath,
              pm_err_log_path: errPath,
            },
            monit: {},
          },
        ]),
      }),
    });

    await collector.pollProcesses();
    await collector.pollLogs();
    await writeFile(outPath, `${await readFile(outPath, "utf8")}second\n`);
    await collector.pollLogs();

    expect(fake.inserted.map((doc) => doc.message)).toEqual([
      "first",
      "second",
    ]);
    expect(fake.getOffsets()["web:out"]?.offset).toBe(
      Buffer.byteLength("first\nsecond\n"),
    );
  });

  test("handles partial lines and truncation", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vpsentinel-pm2-"));
    const outPath = join(dir, "web-out.log");
    await writeFile(outPath, "partial");
    const fake = fakeDb();
    const collector = createPm2Collector({
      serverId: "server",
      db: fake.db,
      processIntervalMs: 10_000,
      logIntervalMs: 10_000,
      maxLinesPerPoll: 200,
      pm2Bin: "pm2",
      execFile: async () => ({
        stdout: JSON.stringify([
          { name: "web", pm_id: 1, pm2_env: { pm_out_log_path: outPath } },
        ]),
      }),
    });

    await collector.pollProcesses();
    await collector.pollLogs();
    expect(fake.inserted).toHaveLength(0);
    await writeFile(outPath, "partial\ncomplete\n");
    await collector.pollLogs();
    expect(fake.inserted.map((doc) => doc.message)).toEqual([
      "partial",
      "complete",
    ]);

    await writeFile(outPath, "fresh\n");
    await collector.pollLogs();
    expect(fake.inserted.at(-1)?.message).toBe("fresh");
  });

  test("limits each poll without losing remaining lines", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vpsentinel-pm2-"));
    const outPath = join(dir, "web-out.log");
    await writeFile(
      outPath,
      Array.from({ length: 201 }, (_, i) => `line-${i}\n`).join(""),
    );
    const fake = fakeDb();
    const collector = createPm2Collector({
      serverId: "server",
      db: fake.db,
      processIntervalMs: 10_000,
      logIntervalMs: 10_000,
      maxLinesPerPoll: 200,
      pm2Bin: "pm2",
      execFile: async () => ({
        stdout: JSON.stringify([
          { name: "web", pm_id: 1, pm2_env: { pm_out_log_path: outPath } },
        ]),
      }),
    });

    await collector.pollProcesses();
    await collector.pollLogs();
    expect(fake.inserted).toHaveLength(200);
    await collector.pollLogs();
    expect(fake.inserted).toHaveLength(201);
    expect(fake.inserted.at(-1)?.message).toBe("line-200");
  });

  test("resets offset when the log file is rotated", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vpsentinel-pm2-"));
    const outPath = join(dir, "web-out.log");
    await writeFile(outPath, "rotated\n");
    const fake = fakeDb();
    fake.setOffsets({ "web:out": { ino: 1, offset: 4 } });
    const collector = createPm2Collector({
      serverId: "server",
      db: fake.db,
      processIntervalMs: 10_000,
      logIntervalMs: 10_000,
      maxLinesPerPoll: 200,
      pm2Bin: "pm2",
      execFile: async () => ({
        stdout: JSON.stringify([
          { name: "web", pm_id: 1, pm2_env: { pm_out_log_path: outPath } },
        ]),
      }),
    });

    await collector.pollProcesses();
    await collector.pollLogs();
    expect(fake.inserted.at(-1)?.message).toBe("rotated");
  });
});
