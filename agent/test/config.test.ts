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
    expect(cfg.collections).toEqual({
      server: "server",
      alertConfig: "alert_config",
      metric: "metric",
      metricRollup: "metric_rollup",
      alert: "alert",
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
});
