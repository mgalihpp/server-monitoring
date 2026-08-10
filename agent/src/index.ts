import { createThresholdEvaluator } from "./alerts";
import { createCollector } from "./collector";
import { loadConfig } from "./config";
import { createMongoDb } from "./db";
import { startHeartbeat } from "./heartbeat";
import { createPm2Collector } from "./pm2";
import { createRollupAccumulator } from "./rollup";
import { startConfigSync } from "./sync";
import type { AlertConfig } from "./types";

async function main() {
  const config = loadConfig();
  const db = createMongoDb(config);
  await db.connect();

  // Bootstrap: verify token, fill Server.hostname/osInfo, start heartbeats.
  const collector = createCollector();
  const firstPayload = await collector.collect();
  await db.registerServer({
    hostname: firstPayload.os.hostname,
    osInfo: firstPayload.os,
  });

  let alertConfig: AlertConfig | null = null;
  const getConfig = (): AlertConfig =>
    alertConfig ?? {
      serverId: config.serverId,
      thresholdCpu: 90,
      thresholdMem: 90,
      thresholdDisk: 90,
      enabled: true,
    };

  const evaluator = createThresholdEvaluator({
    serverId: config.serverId,
    getConfig,
    db,
  });

  const rollup1m = createRollupAccumulator({
    bucket: "1m",
    windowMs: 60_000,
    serverId: config.serverId,
    db,
  });
  const rollup5m = createRollupAccumulator({
    bucket: "5m",
    windowMs: 300_000,
    serverId: config.serverId,
    db,
  });

  const stopSync = startConfigSync(db, config.syncIntervalMs, (cfg) => {
    alertConfig = cfg;
    console.log(
      `[sync] alert config updated: cpu=${cfg.thresholdCpu} mem=${cfg.thresholdMem} disk=${cfg.thresholdDisk} enabled=${cfg.enabled}`,
    );
  });
  const stopHeartbeat = startHeartbeat(db, config.heartbeatIntervalMs);
  const pm2 = createPm2Collector({
    serverId: config.serverId,
    db,
    processIntervalMs: config.pm2ProcessIntervalMs,
    logIntervalMs: config.pm2LogIntervalMs,
    maxLinesPerPoll: config.pm2MaxLinesPerPoll,
    pm2Bin: config.pm2Bin,
  });
  pm2.start();

  const tick = async () => {
    try {
      const ts = new Date();
      const payload = await collector.collect();
      await db.insertMetric({ ts, payload });
      await rollup1m.add(ts, payload);
      await rollup5m.add(ts, payload);
      await evaluator.evaluate(ts, payload);
    } catch (err) {
      console.error("[agent] tick failed:", err);
    }
  };

  // immediate first tick, then interval
  void tick();
  const tickTimer = setInterval(() => void tick(), config.intervalMs);

  const shutdown = async () => {
    clearInterval(tickTimer);
    stopSync();
    stopHeartbeat();
    pm2.stop();
    await db.close();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

main().catch((err) => {
  console.error("[agent] fatal:", err);
  process.exit(1);
});
