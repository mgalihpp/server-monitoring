import { readFileSync } from "node:fs";

export interface AgentConfig {
  serverId: string;
  token: string;
  mongodbUri: string;
  dbName: string;
  collections: {
    server: string;
    alertConfig: string;
    metric: string;
    metricRollup: string;
    alert: string;
    pm2Process: string;
    pm2Log: string;
    pm2LogState: string;
  };
  /** collect tick interval */
  intervalMs: number;
  /** how often to refetch AlertConfig from DB */
  syncIntervalMs: number;
  /** how often to update Server.lastSeenAt */
  heartbeatIntervalMs: number;
  pm2ProcessIntervalMs: number;
  pm2LogIntervalMs: number;
  pm2MaxLinesPerPoll: number;
  pm2Bin: string;
}

export const DEFAULT_COLLECTIONS = {
  server: "server",
  alertConfig: "alert_config",
  metric: "metric",
  metricRollup: "metric_rollup",
  alert: "alert",
  pm2Process: "pm2_process",
  pm2Log: "pm2_log",
  pm2LogState: "pm2_log_state",
} as const;

export function loadConfig(path?: string): AgentConfig {
  const configPath =
    path ?? process.env.AGENT_CONFIG_PATH ?? "/opt/vpsentinel/config.json";
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(configPath, "utf8"));
  } catch (err) {
    throw new Error(
      `cannot read config at ${configPath}: ${(err as Error).message}`,
    );
  }
  return parseConfig(raw);
}

export function parseConfig(raw: unknown): AgentConfig {
  if (typeof raw !== "object" || raw === null) {
    throw new Error("config must be a JSON object");
  }
  const obj = raw as Record<string, unknown>;
  const need = (key: string): string => {
    const v = obj[key];
    if (typeof v !== "string" || v.length === 0) {
      throw new Error(`config.${key} is required`);
    }
    return v;
  };
  const numberOr = (key: string, fallback: number): number =>
    typeof obj[key] === "number" && Number.isFinite(obj[key])
      ? (obj[key] as number)
      : fallback;

  const collections = (
    typeof obj.collections === "object" && obj.collections !== null
      ? (obj.collections as Record<string, unknown>)
      : {}
  ) as Record<string, unknown>;

  return {
    serverId: need("serverId"),
    token: need("token"),
    mongodbUri: need("mongodbUri"),
    dbName:
      typeof obj.dbName === "string" && obj.dbName.length > 0
        ? obj.dbName
        : "monitoring",
    collections: {
      server:
        typeof collections.server === "string"
          ? collections.server
          : DEFAULT_COLLECTIONS.server,
      alertConfig:
        typeof collections.alertConfig === "string"
          ? collections.alertConfig
          : DEFAULT_COLLECTIONS.alertConfig,
      metric:
        typeof collections.metric === "string"
          ? collections.metric
          : DEFAULT_COLLECTIONS.metric,
      metricRollup:
        typeof collections.metricRollup === "string"
          ? collections.metricRollup
          : DEFAULT_COLLECTIONS.metricRollup,
      alert:
        typeof collections.alert === "string"
          ? collections.alert
          : DEFAULT_COLLECTIONS.alert,
      pm2Process:
        typeof collections.pm2Process === "string"
          ? collections.pm2Process
          : DEFAULT_COLLECTIONS.pm2Process,
      pm2Log:
        typeof collections.pm2Log === "string"
          ? collections.pm2Log
          : DEFAULT_COLLECTIONS.pm2Log,
      pm2LogState:
        typeof collections.pm2LogState === "string"
          ? collections.pm2LogState
          : DEFAULT_COLLECTIONS.pm2LogState,
    },
    intervalMs: numberOr("intervalMs", 15_000),
    syncIntervalMs: numberOr("syncIntervalMs", 300_000),
    heartbeatIntervalMs: numberOr("heartbeatIntervalMs", 60_000),
    pm2ProcessIntervalMs: numberOr("pm2ProcessIntervalMs", 30_000),
    pm2LogIntervalMs: numberOr("pm2LogIntervalMs", 5_000),
    pm2MaxLinesPerPoll: numberOr("pm2MaxLinesPerPoll", 200),
    pm2Bin:
      typeof obj.pm2Bin === "string" && obj.pm2Bin.length > 0
        ? obj.pm2Bin
        : "pm2",
  };
}
