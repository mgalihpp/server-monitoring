import type { Bucket, MetricDb, MetricPayload, RollupDoc } from "./types";

export interface RollupAccumulator {
  /** Feed one metric sample; returns the flushed doc when the window closes. */
  add(ts: Date, payload: MetricPayload): Promise<RollupDoc | null>;
}

export interface RollupAccumulatorOptions {
  bucket: Bucket;
  windowMs: number;
  serverId: string;
  db: MetricDb;
}

function avgDisk(payload: MetricPayload): number {
  if (payload.disk.length === 0) return 0;
  return (
    payload.disk.reduce((s, d) => s + d.usePercent, 0) / payload.disk.length
  );
}

export function createRollupAccumulator(
  opts: RollupAccumulatorOptions,
): RollupAccumulator {
  let windowStart: number | null = null;
  let samples = 0;
  let sumCpu = 0;
  let sumMem = 0;
  let sumDisk = 0;
  let sumRx = 0;
  let sumTx = 0;
  let maxCpu = 0;
  let maxMem = 0;
  let lastPayload: MetricPayload | null = null;

  return {
    async add(ts, payload): Promise<RollupDoc | null> {
      const now = ts.getTime();
      if (windowStart === null) {
        windowStart = now;
      }

      samples += 1;
      sumCpu += payload.cpu.usage;
      sumMem += payload.memory.usedPercent;
      sumDisk += avgDisk(payload);
      sumRx += payload.network.rxBytesPerSec;
      sumTx += payload.network.txBytesPerSec;
      maxCpu = Math.max(maxCpu, payload.cpu.usage);
      maxMem = Math.max(maxMem, payload.memory.usedPercent);
      lastPayload = payload;

      if (now - windowStart < opts.windowMs) {
        return null;
      }

      const doc: RollupDoc = {
        serverId: opts.serverId,
        bucket: opts.bucket,
        startAt: new Date(windowStart),
        avgCpu: sumCpu / samples,
        avgMem: sumMem / samples,
        avgDisk: sumDisk / samples,
        maxCpu,
        maxMem,
        netRx: sumRx / samples,
        netTx: sumTx / samples,
        payload: lastPayload,
      };

      await opts.db.insertRollup(doc);

      // reset for the next window, starting at this sample's timestamp
      windowStart = now;
      samples = 0;
      sumCpu = 0;
      sumMem = 0;
      sumDisk = 0;
      sumRx = 0;
      sumTx = 0;
      maxCpu = 0;
      maxMem = 0;
      lastPayload = null;

      return doc;
    },
  };
}
