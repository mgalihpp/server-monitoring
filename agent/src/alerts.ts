import type { AlertConfig, AlertType, MetricDb, MetricPayload } from "./types";

export interface ThresholdEvaluator {
  evaluate(ts: Date, payload: MetricPayload): Promise<void>;
}

export interface ThresholdEvaluatorOptions {
  serverId: string;
  /** returns the current AlertConfig (from sync cache) */
  getConfig: () => AlertConfig;
  db: MetricDb;
  /** min gap between repeated trigger inserts, default 5 min */
  cooldownMs?: number;
}

function avgDisk(payload: MetricPayload): number {
  if (payload.disk.length === 0) return 0;
  return (
    payload.disk.reduce((s, d) => s + d.usePercent, 0) / payload.disk.length
  );
}

export function createThresholdEvaluator(
  opts: ThresholdEvaluatorOptions,
): ThresholdEvaluator {
  const cooldownMs = opts.cooldownMs ?? 300_000;
  const lastTriggeredAt = new Map<AlertType, number>();

  return {
    async evaluate(ts, payload): Promise<void> {
      const cfg = opts.getConfig();
      if (!cfg.enabled) return;

      const checks: Array<{
        type: AlertType;
        value: number;
        threshold: number;
      }> = [
        { type: "cpu", value: payload.cpu.usage, threshold: cfg.thresholdCpu },
        {
          type: "memory",
          value: payload.memory.usedPercent,
          threshold: cfg.thresholdMem,
        },
        { type: "disk", value: avgDisk(payload), threshold: cfg.thresholdDisk },
      ];

      const now = ts.getTime();

      for (const check of checks) {
        const breached = check.value > check.threshold;
        const lastAt = lastTriggeredAt.get(check.type);

        if (breached) {
          if (lastAt === undefined || now - lastAt >= cooldownMs) {
            lastTriggeredAt.set(check.type, now);
            await opts.db.insertAlert({
              type: check.type,
              value: check.value,
              threshold: check.threshold,
            });
          }
        } else if (lastAt !== undefined) {
          lastTriggeredAt.delete(check.type);
          await opts.db.resolveAlert(check.type);
        }
      }
    },
  };
}
