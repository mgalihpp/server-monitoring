/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test";
import { parseConfig } from "../src/config";

describe("parseConfig", () => {
  const valid = {
    serverId: "srv_123",
    token: "tok_abc",
    mongodbUri: "mongodb+srv://u:p@cluster.mongodb.net/monitoring",
  };

  test("parses minimal valid config with defaults", () => {
    const cfg = parseConfig(valid);
    expect(cfg.dbName).toBe("monitoring");
    expect(cfg.intervalMs).toBe(15_000);
    expect(cfg.syncIntervalMs).toBe(300_000);
    expect(cfg.heartbeatIntervalMs).toBe(60_000);
    expect(cfg.pm2ProcessIntervalMs).toBe(30_000);
    expect(cfg.pm2LogIntervalMs).toBe(5_000);
    expect(cfg.pm2MaxLinesPerPoll).toBe(200);
    expect(cfg.pm2Bin).toBe("pm2");
    expect(cfg.collections).toEqual({
      server: "server",
      alertConfig: "alert_config",
      metric: "metric",
      metricRollup: "metric_rollup",
      alert: "alert",
      pm2Process: "pm2_process",
      pm2Log: "pm2_log",
      pm2LogState: "pm2_log_state",
    });
  });

  test("throws when serverId missing", () => {
    const { serverId: _drop, ...rest } = valid;
    expect(() => parseConfig(rest)).toThrow(/serverId/);
  });

  test("throws when token missing", () => {
    const { token: _drop, ...rest } = valid;
    expect(() => parseConfig(rest)).toThrow(/token/);
  });

  test("throws when mongodbUri missing", () => {
    const { mongodbUri: _drop, ...rest } = valid;
    expect(() => parseConfig(rest)).toThrow(/mongodbUri/);
  });

  test("overrides dbName and collections when provided", () => {
    const cfg = parseConfig({
      ...valid,
      dbName: "other",
      collections: { metric: "raw_metrics" },
    });
    expect(cfg.dbName).toBe("other");
    expect(cfg.collections.metric).toBe("raw_metrics");
    expect(cfg.collections.server).toBe("server");
  });

  test("overrides PM2 settings when provided", () => {
    const cfg = parseConfig({
      ...valid,
      pm2ProcessIntervalMs: 10_000,
      pm2LogIntervalMs: 2_000,
      pm2MaxLinesPerPoll: 50,
      pm2Bin: "/usr/local/bin/pm2",
      collections: {
        pm2Process: "custom_process",
        pm2Log: "custom_log",
        pm2LogState: "custom_state",
      },
    });
    expect(cfg.pm2ProcessIntervalMs).toBe(10_000);
    expect(cfg.pm2LogIntervalMs).toBe(2_000);
    expect(cfg.pm2MaxLinesPerPoll).toBe(50);
    expect(cfg.pm2Bin).toBe("/usr/local/bin/pm2");
    expect(cfg.collections.pm2Process).toBe("custom_process");
    expect(cfg.collections.pm2Log).toBe("custom_log");
    expect(cfg.collections.pm2LogState).toBe("custom_state");
  });
});
