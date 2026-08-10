# VPS Agent Metric Collection Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Node.js agent (in this repo) that runs as a `systemd` daemon on a user's VPS, collects complete-but-compact system metrics every 15 seconds via `systeminformation`, writes them **directly to MongoDB Atlas**, evaluates alert thresholds, produces 1m/5m rollups, and updates a heartbeat — all deployable from this machine over SSH in one command.

**Architecture:** Single repo, one `package.json`/`bun.lock` at the root. The agent lives in `agent/` (src + tests) and is typechecked/linted by the existing root gates. At deploy time `esbuild` bundles the agent (plus `systeminformation` + `mongodb` driver) into one self-contained `dist/agent.js` (CJS, node18) so the VPS needs **no node_modules** — only `node` + a systemd unit + a JSON config. A `scripts/deploy-agent.ts` script creates the `Server`/`AlertConfig` docs via Prisma, writes `config.json`, uploads the bundle + systemd unit over SSH (ssh2), and starts the service.

**Tech Stack:** bun · TypeScript (strict, root tsconfig) · `systeminformation` (collection) · `mongodb` driver (agent-side DB access) · `esbuild` (bundling) · `ssh2` (deploy) · `bun:test` (unit tests) · Prisma 6 (web-side Server/AlertConfig creation) · zod v4 (web-side only, existing dep).

---

## Global Constraints

- Package manager is **bun** (`bun.lock`). Install with `bun add`, never npm/yarn.
- Gates after **every** task that touches code: `bun run lint --write` then `bunx tsc --noEmit` — both must pass.
- Agent tests run with `bun test agent/` (bun's built-in test runner — no new test framework). Test files need `/// <reference types="bun-types" />` so root `tsc` can resolve `bun:test`.
- Prisma provider is **mongodb** — no migrations; use `bun run db:push`, never `prisma migrate`. New models use `String @id @map("_id")`, never `@db.ObjectId`.
- MongoDB has **no TTL in Prisma schema** — TTL indexes are created in `scripts/setup-ttl.ts` via the `mongodb` driver's `createIndex`.
- The agent talks to MongoDB with the **same `DATABASE_URL` for now** (spec §10 restricted-user URI is a production hardening step, out of scope).
- `.env` already has `DATABASE_URL`, `VPS_HOST`, `VPS_PORT`, `VPS_USERNAME`, `VPS_PASSWORD`, `VPS_NAME`, `ADMIN_EMAIL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` — never overwrite it or commit secrets. Deploy scripts read from it.
- Spec collections names: `server`, `alert_config`, `metric`, `metric_rollup`, `alert`. Do not rename.
- Do NOT touch the web dashboard/tRPC routers in this plan (separate cycle).

---

### Task 1: Agent dependencies + scaffold + shared types

**Files:**
- Modify: `package.json` (deps added via bun)
- Create: `agent/src/types.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - Deps available to all later agent tasks: `systeminformation`, `mongodb` (runtime); `esbuild`, `ssh2`, `@types/ssh2`, `bun-types` (dev).
  - `agent/src/types.ts` — shared types (`MetricPayload`, `RollupDoc`, `AlertConfig`, `MetricDb`, `Bucket`, `AlertType`) consumed by Tasks 2-7.

- [ ] **Step 1: Install runtime deps**

```bash
bun add systeminformation mongodb
```

- [ ] **Step 2: Install dev deps**

```bash
bun add -d esbuild ssh2 @types/ssh2 bun-types
```

- [ ] **Step 3: Write `agent/src/types.ts`**

```ts
export type Bucket = "1m" | "5m";

export interface CpuPayload {
  /** 0-100 current load */
  usage: number;
  /** load average [1, 5, 15] */
  load: number[];
  /** cpu temperature in °C, null if unavailable */
  temp: number | null;
  /** per-core load percentages */
  perCore: number[];
}

export interface MemoryPayload {
  /** bytes */
  total: number;
  /** bytes */
  used: number;
  usedPercent: number;
  /** total swap bytes */
  swap: number;
  swapUsedPercent: number;
}

export interface DiskPayload {
  fs: string;
  mount: string;
  size: number;
  used: number;
  usePercent: number;
}

export interface NetworkPayload {
  rxBytesPerSec: number;
  txBytesPerSec: number;
  connections: { tcp: number; udp: number };
}

export interface ProcessPayload {
  pid: number;
  name: string;
  cpu: number;
  mem: number;
}

export interface OsPayload {
  hostname: string;
  distro: string;
  release: string;
  arch: string;
  kernel: string;
}

export interface MetricPayload {
  cpu: CpuPayload;
  memory: MemoryPayload;
  disk: DiskPayload[];
  network: NetworkPayload;
  processes: ProcessPayload[];
  uptime: number;
  os: OsPayload;
}

export type AlertType = "cpu" | "memory" | "disk";

export interface AlertConfig {
  serverId: string;
  thresholdCpu: number;
  thresholdMem: number;
  thresholdDisk: number;
  enabled: boolean;
}

export interface RollupDoc {
  serverId: string;
  bucket: Bucket;
  startAt: Date;
  avgCpu: number;
  avgMem: number;
  avgDisk: number;
  maxCpu: number;
  maxMem: number;
  netRx: number;
  netTx: number;
  payload: MetricPayload;
}

/** DB abstraction so rollup/alerts are unit-testable with an in-memory fake. */
export interface MetricDb {
  connect(): Promise<void>;
  close(): Promise<void>;
  registerServer(info: { hostname: string; osInfo: OsPayload }): Promise<void>;
  insertMetric(doc: { ts: Date; payload: MetricPayload }): Promise<void>;
  insertRollup(doc: RollupDoc): Promise<void>;
  fetchAlertConfig(): Promise<AlertConfig>;
  insertAlert(doc: { type: AlertType; value: number; threshold: number }): Promise<void>;
  resolveAlert(type: AlertType): Promise<void>;
  updateHeartbeat(): Promise<void>;
}
```

- [ ] **Step 4: Gates**

Run: `bun run lint --write` and `bunx tsc --noEmit`
Expected: both exit 0 (no agent code yet besides a type-only file).

- [ ] **Step 5: Commit**

```bash
git add package.json bun.lock agent/src/types.ts
git commit -m "feat: add agent deps and shared metric types"
```

---

### Task 2: Config loader

**Files:**
- Create: `agent/src/config.ts`
- Create: `agent/test/config.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `loadConfig(path?)` → validated `AgentConfig` — consumed by Task 6 (`db.ts`), Task 7 (`index.ts`), and Task 8 (deploy writes the file it reads).

- [ ] **Step 1: Write `agent/src/config.ts`**

```ts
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
  };
  /** collect tick interval */
  intervalMs: number;
  /** how often to refetch AlertConfig from DB */
  syncIntervalMs: number;
  /** how often to update Server.lastSeenAt */
  heartbeatIntervalMs: number;
}

export const DEFAULT_COLLECTIONS = {
  server: "server",
  alertConfig: "alert_config",
  metric: "metric",
  metricRollup: "metric_rollup",
  alert: "alert",
} as const;

export function loadConfig(path?: string): AgentConfig {
  const configPath = path ?? process.env.AGENT_CONFIG_PATH ?? "/opt/vpsentinel/config.json";
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(configPath, "utf8"));
  } catch (err) {
    throw new Error(`cannot read config at ${configPath}: ${(err as Error).message}`);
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
    typeof obj[key] === "number" && Number.isFinite(obj[key]) ? (obj[key] as number) : fallback;

  const collections = (
    typeof obj.collections === "object" && obj.collections !== null
      ? (obj.collections as Record<string, unknown>)
      : {}
  ) as Record<string, unknown>;

  return {
    serverId: need("serverId"),
    token: need("token"),
    mongodbUri: need("mongodbUri"),
    dbName: typeof obj.dbName === "string" && obj.dbName.length > 0 ? obj.dbName : "monitoring",
    collections: {
      server: typeof collections.server === "string" ? collections.server : DEFAULT_COLLECTIONS.server,
      alertConfig: typeof collections.alertConfig === "string" ? collections.alertConfig : DEFAULT_COLLECTIONS.alertConfig,
      metric: typeof collections.metric === "string" ? collections.metric : DEFAULT_COLLECTIONS.metric,
      metricRollup: typeof collections.metricRollup === "string" ? collections.metricRollup : DEFAULT_COLLECTIONS.metricRollup,
      alert: typeof collections.alert === "string" ? collections.alert : DEFAULT_COLLECTIONS.alert,
    },
    intervalMs: numberOr("intervalMs", 15_000),
    syncIntervalMs: numberOr("syncIntervalMs", 300_000),
    heartbeatIntervalMs: numberOr("heartbeatIntervalMs", 60_000),
  };
}
```

- [ ] **Step 2: Write `agent/test/config.test.ts`**

```ts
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
```

- [ ] **Step 3: Gates + tests**

Run: `bun test agent/` then `bun run lint --write` then `bunx tsc --noEmit`
Expected: 5 passing tests; lint + tsc exit 0.

- [ ] **Step 4: Commit**

```bash
git add agent/src/config.ts agent/test/config.test.ts
git commit -m "feat(agent): add config loader with validation"
```

---

### Task 3: Collector + payload builder

**Files:**
- Create: `agent/src/collector.ts`
- Create: `agent/test/collector.test.ts`

**Interfaces:**
- Consumes: `MetricPayload`/`OsPayload` from Task 1; `systeminformation`.
- Produces: `createCollector(api?)` → `{ collect(): Promise<MetricPayload> }` and pure `buildPayload(raw: RawMetrics): MetricPayload` — consumed by Task 7 (`index.ts`). The `SystemInfoApi` interface allows tests to stub systeminformation.

- [ ] **Step 1: Write `agent/src/collector.ts`**

```ts
import { loadavg } from "node:os";
import si from "systeminformation";
import type { MetricPayload, OsPayload } from "./types";

/** Subset of systeminformation used by the collector — stubbed in tests. */
export interface SystemInfoApi {
  currentLoad(): Promise<si.Systeminformation.CurrentLoadData>;
  mem(): Promise<si.Systeminformation.MemData>;
  fsSize(): Promise<si.Systeminformation.FsSizeData[]>;
  networkStats(): Promise<si.Systeminformation.NetworkStatsData[]>;
  networkConnections(): Promise<si.Systeminformation.NetworkConnectionsData[]>;
  processes(): Promise<si.Systeminformation.ProcessesData>;
  time(): Promise<si.Systeminformation.TimeData>;
  osInfo(): Promise<si.Systeminformation.OsData>;
  cpuTemperature(): Promise<si.Systeminformation.CpuTemperatureData>;
}

export interface RawMetrics {
  currentLoad: si.Systeminformation.CurrentLoadData;
  mem: si.Systeminformation.MemData;
  fsSize: si.Systeminformation.FsSizeData[];
  networkStats: si.Systeminformation.NetworkStatsData[];
  networkConnections: si.Systeminformation.NetworkConnectionsData[];
  processes: si.Systeminformation.ProcessesData;
  cpuTemp: number | null;
  uptime: number;
  load: number[];
  os: OsPayload;
}

export function buildPayload(raw: RawMetrics): MetricPayload {
  const { currentLoad, mem, fsSize, networkStats, networkConnections, processes } = raw;

  const upInterfaces = networkStats.filter((n) => n.operstate === "up");
  const rxBytesPerSec = upInterfaces.reduce((s, n) => s + Math.max(0, n.rx_sec ?? 0), 0);
  const txBytesPerSec = upInterfaces.reduce((s, n) => s + Math.max(0, n.tx_sec ?? 0), 0);

  const tcp = networkConnections.filter((c) =>
    (c.protocol ?? "").toLowerCase().startsWith("tcp"),
  ).length;
  const udp = networkConnections.filter((c) =>
    (c.protocol ?? "").toLowerCase().startsWith("udp"),
  ).length;

  const topProcesses = [...processes.list]
    .sort((a, b) => b.cpu - a.cpu)
    .slice(0, 10)
    .map((p) => ({ pid: p.pid, name: p.name, cpu: p.cpu, mem: p.mem }));

  const swapUsedPercent = mem.swaptotal > 0 ? (mem.swapused / mem.swaptotal) * 100 : 0;

  return {
    cpu: {
      usage: currentLoad.currentLoad,
      load: raw.load,
      temp: raw.cpuTemp,
      perCore: currentLoad.cpus.map((c) => c.load),
    },
    memory: {
      total: mem.total,
      used: mem.used,
      usedPercent: mem.total > 0 ? (mem.used / mem.total) * 100 : 0,
      swap: mem.swaptotal,
      swapUsedPercent,
    },
    disk: fsSize.map((d) => ({
      fs: d.fs,
      mount: d.mount,
      size: d.size,
      used: d.used,
      usePercent: d.use ?? 0,
    })),
    network: { rxBytesPerSec, txBytesPerSec, connections: { tcp, udp } },
    processes: topProcesses,
    uptime: raw.uptime,
    os: raw.os,
  };
}

export function createCollector(api: SystemInfoApi = si) {
  return {
    async collect(): Promise<MetricPayload> {
      const [currentLoad, mem, fsSize, networkStats, networkConnections, processes, time, osInfo] =
        await Promise.all([
          api.currentLoad(),
          api.mem(),
          api.fsSize(),
          api.networkStats(),
          api.networkConnections(),
          api.processes(),
          api.time(),
          api.osInfo(),
        ]);

      let cpuTemp: number | null = null;
      try {
        const temp = await api.cpuTemperature();
        cpuTemp = typeof temp.main === "number" ? temp.main : null;
      } catch {
        cpuTemp = null;
      }

      return buildPayload({
        currentLoad,
        mem,
        fsSize,
        networkStats,
        networkConnections,
        processes,
        cpuTemp,
        uptime: time.uptime,
        load: loadavg(),
        os: {
          hostname: osInfo.hostname,
          distro: osInfo.distro,
          release: osInfo.release,
          arch: osInfo.arch,
          kernel: osInfo.kernel,
        },
      });
    },
  };
}
```

- [ ] **Step 2: Write `agent/test/collector.test.ts`**

```ts
/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test";
import { buildPayload, type RawMetrics } from "../src/collector";

const os = { hostname: "vps-01", distro: "Ubuntu", release: "24.04", arch: "x64", kernel: "6.8.0" };

const raw: RawMetrics = {
  currentLoad: { avgLoad: 0, currentLoad: 42.3, cpus: [{ load: 41 }, { load: 43 }] } as never,
  mem: { total: 16_777_216, used: 8_000_000, swaptotal: 2_000_000, swapused: 100_000 } as never,
  fsSize: [
    { fs: "/dev/sda1", mount: "/", size: 51_200, used: 21_000, use: 41 },
    { fs: "/dev/sdb1", mount: "/data", size: 100_000, used: 50_000, use: 50 },
  ] as never,
  networkStats: [
    { iface: "eth0", operstate: "up", rx_sec: 15_200, tx_sec: 3_100 },
    { iface: "lo", operstate: "up", rx_sec: 1_000, tx_sec: 1_000 },
  ] as never,
  networkConnections: [
    { protocol: "tcp" },
    { protocol: "tcp" },
    { protocol: "udp" },
    { protocol: "udp" },
  ] as never,
  processes: {
    list: [
      { pid: 1, name: "systemd", cpu: 0.1, mem: 0.3 },
      { pid: 2, name: "high", cpu: 99.9, mem: 1 },
    ],
  } as never,
  cpuTemp: 55.2,
  uptime: 86_400,
  load: [0.8, 0.6, 0.5],
  os,
};

describe("buildPayload", () => {
  test("maps cpu usage, per-core, and load", () => {
    const p = buildPayload(raw);
    expect(p.cpu.usage).toBe(42.3);
    expect(p.cpu.load).toEqual([0.8, 0.6, 0.5]);
    expect(p.cpu.temp).toBe(55.2);
    expect(p.cpu.perCore).toEqual([41, 43]);
  });

  test("computes memory percentages", () => {
    const p = buildPayload(raw);
    expect(p.memory.usedPercent).toBeCloseTo((8_000_000 / 16_777_216) * 100, 5);
    expect(p.memory.swapUsedPercent).toBeCloseTo((100_000 / 2_000_000) * 100, 5);
  });

  test("maps disk entries", () => {
    const p = buildPayload(raw);
    expect(p.disk).toHaveLength(2);
    expect(p.disk[0]).toEqual({ fs: "/dev/sda1", mount: "/", size: 51_200, used: 21_000, usePercent: 41 });
  });

  test("sums up interfaces for network rates", () => {
    const p = buildPayload(raw);
    expect(p.network.rxBytesPerSec).toBe(16_200);
    expect(p.network.txBytesPerSec).toBe(4_100);
    expect(p.network.connections.tcp).toBe(2);
    expect(p.network.connections.udp).toBe(2);
  });

  test("sorts top 10 processes by cpu desc", () => {
    const p = buildPayload(raw);
    expect(p.processes[0]).toEqual({ pid: 2, name: "high", cpu: 99.9, mem: 1 });
  });

  test("uses 0 swap percent when no swap", () => {
    const p = buildPayload({ ...raw, mem: { total: 1, used: 1, swaptotal: 0, swapused: 0 } as never });
    expect(p.memory.swapUsedPercent).toBe(0);
  });

  test("ignores down interfaces and negative rx_sec on first call", () => {
    const p = buildPayload({
      ...raw,
      networkStats: [
        { iface: "eth0", operstate: "up", rx_sec: -1, tx_sec: -1 },
        { iface: "eth1", operstate: "down", rx_sec: 999, tx_sec: 999 },
      ] as never,
    });
    expect(p.network.rxBytesPerSec).toBe(0);
    expect(p.network.txBytesPerSec).toBe(0);
  });
});
```

- [ ] **Step 3: Gates + tests**

Run: `bun test agent/` then `bun run lint --write` then `bunx tsc --noEmit`
Expected: prior 5 + 7 new tests pass; lint + tsc exit 0.

- [ ] **Step 4: Commit**

```bash
git add agent/src/collector.ts agent/test/collector.test.ts
git commit -m "feat(agent): add systeminformation collector and payload builder"
```

---

### Task 4: Rollup accumulator

**Files:**
- Create: `agent/src/rollup.ts`
- Create: `agent/test/rollup.test.ts`

**Interfaces:**
- Consumes: `MetricPayload`, `RollupDoc`, `Bucket`, `MetricDb` from Task 1.
- Produces: `createRollupAccumulator({ bucket, windowMs, serverId, db })` → `{ add(ts, payload): Promise<RollupDoc | null> }` — consumed by Task 7 (two instances: 1m/60_000ms, 5m/300_000ms).

- [ ] **Step 1: Write `agent/src/rollup.ts`**

```ts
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
  return payload.disk.reduce((s, d) => s + d.usePercent, 0) / payload.disk.length;
}

export function createRollupAccumulator(opts: RollupAccumulatorOptions): RollupAccumulator {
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

      // reset for the next window
      windowStart = null;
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
```

- [ ] **Step 2: Write `agent/test/rollup.test.ts`**

```ts
/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test";
import { createRollupAccumulator } from "../src/rollup";
import type { MetricDb, MetricPayload, RollupDoc } from "../src/types";

function makePayload(over: Partial<MetricPayload> = {}): MetricPayload {
  return {
    cpu: { usage: 10, load: [1, 1, 1], temp: null, perCore: [10] },
    memory: { total: 1, used: 0.5, usedPercent: 50, swap: 0, swapUsedPercent: 0 },
    disk: [{ fs: "/dev/sda1", mount: "/", size: 100, used: 50, usePercent: 50 }],
    network: { rxBytesPerSec: 100, txBytesPerSec: 200, connections: { tcp: 1, udp: 0 } },
    processes: [],
    uptime: 1,
    os: { hostname: "vps-01", distro: "Ubuntu", release: "24.04", arch: "x64", kernel: "6.8.0" },
    ...over,
  };
}

function makeDb() {
  const inserted: RollupDoc[] = [];
  const db: MetricDb = {
    insertRollup: async (doc) => {
      inserted.push(doc);
    },
  } as unknown as MetricDb;
  return { db, inserted };
}

describe("createRollupAccumulator", () => {
  test("flushes after window closes with averages and maxes", async () => {
    const { db, inserted } = makeDb();
    const acc = createRollupAccumulator({ bucket: "1m", windowMs: 60_000, serverId: "srv_1", db });

    const t0 = new Date(1_000_000_000_000);
    await acc.add(t0, makePayload({ cpu: { ...makePayload().cpu, usage: 10 }, memory: { ...makePayload().memory, usedPercent: 50 } }));
    await acc.add(new Date(t0.getTime() + 15_000), makePayload({ cpu: { ...makePayload().cpu, usage: 90 }, memory: { ...makePayload().memory, usedPercent: 80 } }));
    const doc = await acc.add(new Date(t0.getTime() + 60_000), makePayload({ cpu: { ...makePayload().cpu, usage: 80 }, memory: { ...makePayload().memory, usedPercent: 70 } }));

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
    const acc = createRollupAccumulator({ bucket: "5m", windowMs: 300_000, serverId: "srv_1", db });
    const t0 = new Date(2_000_000_000_000);
    await acc.add(t0, makePayload());
    await acc.add(new Date(t0.getTime() + 300_000), makePayload());
    expect(inserted).toHaveLength(1);

    const second = await acc.add(new Date(t0.getTime() + 600_000), makePayload());
    expect(inserted).toHaveLength(2);
    expect(second).not.toBeNull();
    expect(second?.startAt.getTime()).toBe(t0.getTime() + 300_000);
  });

  test("does not flush before the window closes", async () => {
    const { db, inserted } = makeDb();
    const acc = createRollupAccumulator({ bucket: "1m", windowMs: 60_000, serverId: "srv_1", db });
    await acc.add(new Date(3_000_000_000_000), makePayload());
    await acc.add(new Date(3_000_000_000_000 + 59_000), makePayload());
    expect(inserted).toHaveLength(0);
  });
});
```

- [ ] **Step 3: Gates + tests**

Run: `bun test agent/` then `bun run lint --write` then `bunx tsc --noEmit`
Expected: prior 12 + 3 new tests pass; lint + tsc exit 0.

- [ ] **Step 4: Commit**

```bash
git add agent/src/rollup.ts agent/test/rollup.test.ts
git commit -m "feat(agent): add in-memory rollup accumulator"
```

---

### Task 5: Alert threshold evaluator

**Files:**
- Create: `agent/src/alerts.ts`
- Create: `agent/test/alerts.test.ts`

**Interfaces:**
- Consumes: `AlertConfig`, `AlertType`, `MetricDb` from Task 1.
- Produces: `createThresholdEvaluator({ serverId, getConfig, db, cooldownMs? })` → `{ evaluate(ts, payload): Promise<void> }` — consumed by Task 7.

- [ ] **Step 1: Write `agent/src/alerts.ts`**

```ts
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
  return payload.disk.reduce((s, d) => s + d.usePercent, 0) / payload.disk.length;
}

export function createThresholdEvaluator(opts: ThresholdEvaluatorOptions): ThresholdEvaluator {
  const cooldownMs = opts.cooldownMs ?? 300_000;
  const lastTriggeredAt = new Map<AlertType, number>();

  return {
    async evaluate(ts, payload): Promise<void> {
      const cfg = opts.getConfig();
      if (!cfg.enabled) return;

      const checks: Array<{ type: AlertType; value: number; threshold: number }> = [
        { type: "cpu", value: payload.cpu.usage, threshold: cfg.thresholdCpu },
        { type: "memory", value: payload.memory.usedPercent, threshold: cfg.thresholdMem },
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
```

- [ ] **Step 2: Write `agent/test/alerts.test.ts`**

```ts
/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test";
import { createThresholdEvaluator } from "../src/alerts";
import type { AlertConfig, AlertType, MetricDb, MetricPayload } from "../src/types";

function makePayload(over: Partial<MetricPayload> = {}): MetricPayload {
  return {
    cpu: { usage: 10, load: [1, 1, 1], temp: null, perCore: [10] },
    memory: { total: 1, used: 0.5, usedPercent: 50, swap: 0, swapUsedPercent: 0 },
    disk: [{ fs: "/dev/sda1", mount: "/", size: 100, used: 50, usePercent: 50 }],
    network: { rxBytesPerSec: 0, txBytesPerSec: 0, connections: { tcp: 0, udp: 0 } },
    processes: [],
    uptime: 1,
    os: { hostname: "vps-01", distro: "Ubuntu", release: "24.04", arch: "x64", kernel: "6.8.0" },
    ...over,
  };
}

function makeConfig(over: Partial<AlertConfig> = {}): AlertConfig {
  return { serverId: "srv_1", thresholdCpu: 90, thresholdMem: 90, thresholdDisk: 90, enabled: true, ...over };
}

function makeDb() {
  const alerts: Array<{ type: AlertType; value: number; threshold: number }> = [];
  const resolved: AlertType[] = [];
  const db: MetricDb = {
    insertAlert: async (d) => alerts.push(d),
    resolveAlert: async (type) => resolved.push(type),
  } as unknown as MetricDb;
  return { db, alerts, resolved };
}

describe("createThresholdEvaluator", () => {
  test("inserts an alert when a threshold is breached", async () => {
    const { db, alerts } = makeDb();
    const ev = createThresholdEvaluator({ serverId: "srv_1", getConfig: () => makeConfig({ thresholdCpu: 50 }), db });
    await ev.evaluate(new Date(1_000_000_000_000), makePayload({ cpu: { ...makePayload().cpu, usage: 80 } }));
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
    await ev.evaluate(t0, makePayload({ cpu: { ...makePayload().cpu, usage: 80 } }));
    await ev.evaluate(new Date(t0.getTime() + 15_000), makePayload({ cpu: { ...makePayload().cpu, usage: 95 } }));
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
    await ev.evaluate(t0, makePayload({ cpu: { ...makePayload().cpu, usage: 80 } }));
    await ev.evaluate(new Date(t0.getTime() + 120_000), makePayload({ cpu: { ...makePayload().cpu, usage: 81 } }));
    expect(alerts).toHaveLength(2);
  });

  test("resolves an alert when back below threshold", async () => {
    const { db, alerts, resolved } = makeDb();
    const ev = createThresholdEvaluator({ serverId: "srv_1", getConfig: () => makeConfig({ thresholdCpu: 50 }), db });
    const t0 = new Date(1_000_000_000_000);
    await ev.evaluate(t0, makePayload({ cpu: { ...makePayload().cpu, usage: 80 } }));
    await ev.evaluate(new Date(t0.getTime() + 15_000), makePayload({ cpu: { ...makePayload().cpu, usage: 10 } }));
    expect(alerts).toHaveLength(1);
    expect(resolved).toEqual(["cpu"]);
  });

  test("does nothing when config disabled", async () => {
    const { db, alerts, resolved } = makeDb();
    const ev = createThresholdEvaluator({ serverId: "srv_1", getConfig: () => makeConfig({ thresholdCpu: 50, enabled: false }), db });
    await ev.evaluate(new Date(1_000_000_000_000), makePayload({ cpu: { ...makePayload().cpu, usage: 99 } }));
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
```

- [ ] **Step 3: Gates + tests**

Run: `bun test agent/` then `bun run lint --write` then `bunx tsc --noEmit`
Expected: prior 15 + 6 new tests pass; lint + tsc exit 0.

- [ ] **Step 4: Commit**

```bash
git add agent/src/alerts.ts agent/test/alerts.test.ts
git commit -m "feat(agent): add alert threshold evaluator"
```

---

### Task 6: MongoDB DB adapter + heartbeat

**Files:**
- Create: `agent/src/db.ts`
- Create: `agent/src/heartbeat.ts`

**Interfaces:**
- Consumes: `AgentConfig` from Task 2; `MetricDb` + payload types from Task 1; `mongodb` driver.
- Produces:
  - `createMongoDb(config: AgentConfig): MetricDb` — the real adapter consumed by Task 7. Not unit-tested (needs a live Mongo); verified via Task 11 E2E.
  - `startHeartbeat(db: MetricDb, intervalMs: number): () => void` — consumed by Task 7.

- [ ] **Step 1: Write `agent/src/db.ts`**

```ts
import { MongoClient } from "mongodb";
import type { AgentConfig } from "./config";
import type { AlertConfig, AlertType, MetricDb, MetricPayload, OsPayload } from "./types";

export function createMongoDb(config: AgentConfig): MetricDb {
  const client = new MongoClient(config.mongodbUri);
  const database = () => client.db(config.dbName);
  const col = {
    server: () => database().collection(config.collections.server),
    alertConfig: () => database().collection(config.collections.alertConfig),
    metric: () => database().collection(config.collections.metric),
    metricRollup: () => database().collection(config.collections.metricRollup),
    alert: () => database().collection(config.collections.alert),
  };

  const DEFAULTS: AlertConfig = {
    serverId: config.serverId,
    thresholdCpu: 90,
    thresholdMem: 90,
    thresholdDisk: 90,
    enabled: true,
  };

  return {
    async connect() {
      await client.connect();
    },
    async close() {
      await client.close();
    },
    async registerServer(info: { hostname: string; osInfo: OsPayload }) {
      const res = await col.server().updateOne(
        { _id: config.serverId, token: config.token },
        { $set: { hostname: info.hostname, osInfo: info.osInfo, status: "active", lastSeenAt: new Date() } },
      );
      if (res.matchedCount === 0) {
        throw new Error("server not found or token invalid");
      }
    },
    async insertMetric(doc: { ts: Date; payload: MetricPayload }) {
      await col.metric().insertOne({
        serverId: config.serverId,
        ts: doc.ts,
        payload: doc.payload,
      });
    },
    async insertRollup(doc) {
      await col.metricRollup().insertOne({
        serverId: doc.serverId,
        bucket: doc.bucket,
        startAt: doc.startAt,
        avgCpu: doc.avgCpu,
        avgMem: doc.avgMem,
        avgDisk: doc.avgDisk,
        maxCpu: doc.maxCpu,
        maxMem: doc.maxMem,
        netRx: doc.netRx,
        netTx: doc.netTx,
        payload: doc.payload,
      });
    },
    async fetchAlertConfig(): Promise<AlertConfig> {
      const found = await col.alertConfig().findOne({ serverId: config.serverId });
      if (!found) return DEFAULTS;
      return {
        serverId: config.serverId,
        thresholdCpu: typeof found.thresholdCpu === "number" ? found.thresholdCpu : 90,
        thresholdMem: typeof found.thresholdMem === "number" ? found.thresholdMem : 90,
        thresholdDisk: typeof found.thresholdDisk === "number" ? found.thresholdDisk : 90,
        enabled: found.enabled !== false,
      };
    },
    async insertAlert(doc: { type: AlertType; value: number; threshold: number }) {
      await col.alert().insertOne({
        serverId: config.serverId,
        type: doc.type,
        value: doc.value,
        threshold: doc.threshold,
        status: "triggered",
        createdAt: new Date(),
      });
    },
    async resolveAlert(type: AlertType) {
      await col.alert().updateMany(
        { serverId: config.serverId, type, status: "triggered" },
        { $set: { status: "resolved" } },
      );
    },
    async updateHeartbeat() {
      await col.server().updateOne(
        { _id: config.serverId },
        { $set: { lastSeenAt: new Date() } },
      );
    },
  };
}
```

- [ ] **Step 2: Write `agent/src/heartbeat.ts`**

```ts
import type { MetricDb } from "./types";

/** Returns a stop function. Logs and swallows heartbeat errors so a DB blip never crashes the agent. */
export function startHeartbeat(db: MetricDb, intervalMs: number): () => void {
  const timer = setInterval(() => {
    db.updateHeartbeat().catch((err) => {
      console.error("[heartbeat] update failed:", err);
    });
  }, intervalMs);
  return () => clearInterval(timer);
}
```

- [ ] **Step 3: Gates**

Run: `bun run lint --write` then `bunx tsc --noEmit`
Expected: both exit 0. (No new unit tests here — covered by E2E in Task 11.)

- [ ] **Step 4: Commit**

```bash
git add agent/src/db.ts agent/src/heartbeat.ts
git commit -m "feat(agent): add mongodb adapter and heartbeat"
```

---

### Task 7: Orchestration (sync + index.ts)

**Files:**
- Create: `agent/src/sync.ts`
- Create: `agent/src/index.ts`

**Interfaces:**
- Consumes: `loadConfig` (Task 2), `createCollector` (Task 3), `createRollupAccumulator` (Task 4), `createThresholdEvaluator` (Task 5), `createMongoDb` + `startHeartbeat` (Task 6).
- Produces: `main()` — the daemon entrypoint bundled by Task 8. `startConfigSync(db, intervalMs, onChange)` pulls the latest `AlertConfig` every 5 min and pushes it to the evaluator (config sync per spec §4/§11; in-memory cache — spec's local file cache is covered by storing config in MongoDB itself).

- [ ] **Step 1: Write `agent/src/sync.ts`**

```ts
import type { AlertConfig, MetricDb } from "./types";

/** Polls AlertConfig from the DB and pushes it to onChange. Returns a stop function. */
export function startConfigSync(
  db: MetricDb,
  intervalMs: number,
  onChange: (config: AlertConfig) => void,
): () => void {
  const poll = () => {
    db.fetchAlertConfig()
      .then(onChange)
      .catch((err) => {
        console.error("[sync] fetchAlertConfig failed:", err);
      });
  };
  poll();
  const timer = setInterval(poll, intervalMs);
  return () => clearInterval(timer);
}
```

- [ ] **Step 2: Write `agent/src/index.ts`**

```ts
import { createThresholdEvaluator } from "./alerts";
import { createCollector } from "./collector";
import { loadConfig } from "./config";
import { createMongoDb } from "./db";
import { startHeartbeat } from "./heartbeat";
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
    console.log(`[sync] alert config updated: cpu=${cfg.thresholdCpu} mem=${cfg.thresholdMem} disk=${cfg.thresholdDisk} enabled=${cfg.enabled}`);
  });
  const stopHeartbeat = startHeartbeat(db, config.heartbeatIntervalMs);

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
```

- [ ] **Step 3: Gates**

Run: `bun run lint --write` then `bunx tsc --noEmit`
Expected: both exit 0.

- [ ] **Step 4: Commit**

```bash
git add agent/src/sync.ts agent/src/index.ts
git commit -m "feat(agent): add config sync and daemon orchestration"
```

---

### Task 8: Bundle the agent with esbuild

**Files:**
- Create: `scripts/build-agent.ts`
- Modify: `package.json` (add `agent:build`, `agent:test`, `deploy:agent`, `deploy:ttl` scripts)

**Interfaces:**
- Consumes: `agent/src/index.ts` (Task 7) + all agent modules; `esbuild` (dev dep, Task 1).
- Produces: `dist/agent.js` (self-contained CJS bundle, node18 target) — uploaded to the VPS by Task 10.

- [ ] **Step 1: Write `scripts/build-agent.ts`**

```ts
import { build } from "esbuild";
import { mkdirSync } from "node:fs";

mkdirSync("dist", { recursive: true });

const result = await build({
  entryPoints: ["agent/src/index.ts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node18",
  outfile: "dist/agent.js",
  banner: {
    // esbuild keeps native node modules external automatically (platform: node).
    js: "/* VPSentinel agent bundle - built with esbuild */",
  },
  logLevel: "info",
});

if (result.errors.length > 0) {
  console.error("build failed");
  process.exit(1);
}
```

- [ ] **Step 2: Add scripts to `package.json`**

```jsonc
{
  "agent:build": "bun run scripts/build-agent.ts",
  "agent:test": "bun test agent/",
  "deploy:agent": "bun run scripts/deploy-agent.ts",
  "deploy:ttl": "bun run scripts/setup-ttl.ts"
}
```

- [ ] **Step 3: Build + sanity check**

Run: `bun run agent:build`
Expected: `dist/agent.js` exists. Then verify the bundle is valid JS and loads (it will try to read config and exit non-zero if missing — that's fine):
Run: `node -e "const p = require('./dist/agent.js'); console.log(typeof p)"`
Expected: prints `undefined` (main runs immediately); no syntax error.

- [ ] **Step 4: Gates**

Run: `bun run lint --write` then `bunx tsc --noEmit`
Expected: both exit 0.

- [ ] **Step 5: Commit**

```bash
git add scripts/build-agent.ts package.json
git commit -m "feat(agent): add esbuild bundle script"
```

---

### Task 9: Prisma schema + TTL bootstrap

**Files:**
- Modify: `prisma/schema.prisma` (add `Server`, `AlertConfig`, `Metric`, `MetricRollup`, `Alert` models)
- Create: `scripts/setup-ttl.ts`

**Interfaces:**
- Consumes: `DATABASE_URL` in `.env`; Prisma 6 + `mongodb` driver.
- Produces:
  - Prisma models `Server`, `AlertConfig`, `Metric`, `MetricRollup`, `Alert` — consumed by Task 10 (deploy creates `Server` + `AlertConfig`).
  - TTL indexes on `metric.ts` (7d), `metric_rollup.startAt` for bucket `1m` (30d) and `5m` (90d) — matches spec §8. Partial TTL indexes let one collection carry two expiry policies.

- [ ] **Step 1: Add models to `prisma/schema.prisma`**

Append (keep the existing auth models untouched):

```prisma
// ==========================================================================
// VPSentinel monitoring models
// ==========================================================================

model Server {
  id         String   @id @map("_id")
  name       String
  ipAddress  String?
  token      String   @unique
  userId     String
  hostname   String?
  osInfo     Json?
  status     String   @default("active")
  lastSeenAt DateTime?
  createdAt  DateTime @default(now())
  @@map("server")
}

model AlertConfig {
  id            String  @id @map("_id")
  serverId      String  @unique
  thresholdCpu  Float   @default(90)
  thresholdMem  Float   @default(90)
  thresholdDisk Float   @default(90)
  enabled       Boolean @default(true)
  @@map("alert_config")
}

model Metric {
  id       String   @id @map("_id")
  serverId String
  ts       DateTime
  payload  Json
  @@index([serverId, ts])
  @@map("metric")
}

model MetricRollup {
  id       String   @id @map("_id")
  serverId String
  bucket   String
  startAt  DateTime
  avgCpu   Float
  avgMem   Float
  avgDisk  Float
  maxCpu   Float
  maxMem   Float
  netRx    Float
  netTx    Float
  payload  Json
  @@index([serverId, bucket, startAt])
  @@map("metric_rollup")
}

model Alert {
  id        String   @id @map("_id")
  serverId  String
  type      String
  value     Float
  threshold Float
  status    String   @default("triggered")
  createdAt DateTime @default(now())
  @@index([serverId, createdAt])
  @@map("alert")
}
```

- [ ] **Step 2: Generate + push**

Run: `bun run db:generate` then `bun run db:push`
Expected: `Generated Prisma Client ...` then `The database is now in sync with your schema.` Requires `DATABASE_URL` reachable.

- [ ] **Step 3: Write `scripts/setup-ttl.ts`**

```ts
import { MongoClient } from "mongodb";

const uri = process.env.DATABASE_URL;
if (!uri) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}

const dbName = new URL(uri.replace("mongodb+srv://", "mongodb://")).pathname.replace(/^\//, "").split("?")[0] || "monitoring";
const client = new MongoClient(uri);
await client.connect();

const db = client.db(dbName);

await db.collection("metric").createIndex({ ts: 1 }, { expireAfterSeconds: 7 * 24 * 3600 });

await db.collection("metric_rollup").createIndex(
  { startAt: 1 },
  { expireAfterSeconds: 30 * 24 * 3600, partialFilterExpression: { bucket: "1m" } },
);
await db.collection("metric_rollup").createIndex(
  { startAt: 1 },
  { expireAfterSeconds: 90 * 24 * 3600, partialFilterExpression: { bucket: "5m" } },
);

console.log("TTL indexes created");
await client.close();
```

- [ ] **Step 4: Run TTL bootstrap**

Run: `bun run deploy:ttl`
Expected: prints `TTL indexes created`.

- [ ] **Step 5: Gates**

Run: `bun run lint --write` then `bunx tsc --noEmit`
Expected: both exit 0.

- [ ] **Step 6: Commit**

```bash
git add prisma/schema.prisma scripts/setup-ttl.ts package.json
git commit -m "feat: add monitoring prisma models and ttl bootstrap script"
```

---

### Task 10: Deploy script (SSH to VPS)

**Files:**
- Create: `scripts/deploy-agent.ts`

**Interfaces:**
- Consumes: `.env` (`DATABASE_URL`, `VPS_HOST`, `VPS_PORT`, `VPS_USERNAME`, `VPS_PASSWORD`, `VPS_NAME`, `ADMIN_EMAIL`); Prisma `Server`/`AlertConfig`/`User` models (Task 9); `dist/agent.js` (Task 8); `ssh2` + `esbuild` (dev deps).
- Produces: A `Server` + `AlertConfig` doc in MongoDB, `config.json` written to `/opt/vpsentinel/`, the bundle uploaded, and a running `systemd` service `vpsentinel-agent` on the VPS.

- [ ] **Step 1: Write `scripts/deploy-agent.ts`**

```ts
import { randomBytes, randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { Client } from "ssh2";
import { build } from "esbuild";
import { prisma } from "@/lib/db";

const env = process.env as Record<string, string | undefined>;
const required = ["DATABASE_URL", "VPS_HOST", "VPS_PORT", "VPS_USERNAME", "VPS_PASSWORD", "VPS_NAME", "ADMIN_EMAIL"];
for (const key of required) {
  if (!env[key]) {
    console.error(`Missing required env: ${key}`);
    process.exit(1);
  }
}

const dbName = new URL(env.DATABASE_URL!.replace("mongodb+srv://", "mongodb://")).pathname.replace(/^\//, "").split("?")[0] || "monitoring";

async function ensureServer() {
  let server = await prisma.server.findFirst({ where: { name: env.VPS_NAME! } });
  if (!server) {
    const admin = await prisma.user.findUnique({ where: { email: env.ADMIN_EMAIL! } });
    if (!admin) {
      console.error(`No user with email ${env.ADMIN_EMAIL}. Sign up first.`);
      process.exit(1);
    }
    server = await prisma.server.create({
      data: {
        id: randomUUID(),
        name: env.VPS_NAME!,
        ipAddress: env.VPS_HOST,
        token: randomBytes(32).toString("hex"),
        userId: admin.id,
      },
    });
  }
  const alertConfig = await prisma.alertConfig.upsert({
    where: { serverId: server.id },
    update: {},
    create: { id: randomUUID(), serverId: server.id },
  });
  return { server, alertConfig };
}

async function buildBundle() {
  await build({
    entryPoints: ["agent/src/index.ts"],
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node18",
    outfile: "dist/agent.js",
    logLevel: "silent",
  });
}

const systemdUnit = (nodeBin: string) => `[Unit]
Description=VPSentinel Agent
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=${nodeBin} /opt/vpsentinel/agent.js
WorkingDirectory=/opt/vpsentinel
Restart=always
RestartSec=5
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
`;

async function main() {
  const { server } = await ensureServer();
  await buildBundle();

  const config = {
    serverId: server.id,
    token: server.token,
    mongodbUri: env.DATABASE_URL,
    dbName,
    collections: {
      server: "server",
      alertConfig: "alert_config",
      metric: "metric",
      metricRollup: "metric_rollup",
      alert: "alert",
    },
    intervalMs: 15_000,
    syncIntervalMs: 300_000,
    heartbeatIntervalMs: 60_000,
  };
  writeFileSync("dist/agent-config.json", JSON.stringify(config, null, 2));

  const client = new Client();
  await new Promise<void>((resolve, reject) => {
    client
      .on("ready", () => resolve())
      .on("error", reject)
      .connect({
        host: env.VPS_HOST,
        port: Number(env.VPS_PORT),
        username: env.VPS_USERNAME,
        password: env.VPS_PASSWORD,
      });
  });

  const exec = (command: string): Promise<string> =>
    new Promise((resolve, reject) => {
      client.exec(command, (err, stream) => {
        if (err) return reject(err);
        let out = "";
        stream.on("close", (code) => {
          if (code === 0) resolve(out);
          else reject(new Error(`exit ${code}: ${out}`));
        });
        stream.on("data", (d) => {
          out += d.toString();
        });
      });
    });

  console.log("Connected. Ensuring node + directories...");
  await exec("mkdir -p /opt/vpsentinel");
  try {
    await exec("command -v node");
  } catch {
    console.log("Node not found, installing via nodesource...");
    await exec("curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && apt-get install -y nodejs");
  }
  const nodeBin = (await exec("which node")).trim();

  console.log("Uploading bundle + config...");
  await new Promise<void>((resolve, reject) => {
    client.sftp((err, sftp) => {
      if (err) return reject(err);
      sftp.fastPut("dist/agent.js", "/opt/vpsentinel/agent.js", (putErr) => {
        if (putErr) return reject(putErr);
        sftp.fastPut("dist/agent-config.json", "/opt/vpsentinel/config.json", (cfgErr) => {
          if (cfgErr) return reject(cfgErr);
          sftp.chmod("/opt/vpsentinel/config.json", 0o600, (chmodErr) => {
            if (chmodErr) return reject(chmodErr);
            resolve();
          });
        });
      });
    });
  });

  console.log("Writing systemd unit + starting service...");
  const unit = systemdUnit(nodeBin);
  await exec(`printf '%s' ${JSON.stringify(unit)} > /etc/systemd/system/vpsentinel-agent.service`);
  await exec("systemctl daemon-reload");
  await exec("systemctl enable --now vpsentinel-agent");
  const status = await exec("systemctl is-active vpsentinel-agent");
  console.log(`Service status: ${status}`);

  client.end();
  console.log(`Deployed. Server id: ${server.id}`);
}

main().catch((err) => {
  console.error("Deploy failed:", err);
  process.exit(1);
});
```

- [ ] **Step 2: Gates**

Run: `bun run lint --write` then `bunx tsc --noEmit`
Expected: both exit 0. (Prisma client must be generated from Task 9 for the models to resolve.)

- [ ] **Step 3: Commit**

```bash
git add scripts/deploy-agent.ts
git commit -m "feat(agent): add ssh deploy script"
```

---

### Task 11: Deploy + end-to-end verification

**Files:**
- None (runtime verification).

**Interfaces:**
- Consumes: everything from Tasks 1-10; the real VPS (`VPS_*` env) + live Atlas MongoDB.

- [ ] **Step 1: Deploy**

Run: `bun run deploy:agent`
Expected:
- Prints `Deployed. Server id: <id>`.
- `systemctl is-active vpsentinel-agent` returns `active`.

If deploy fails, check the SSH command output for the failing step; the script fails fast with a message.

- [ ] **Step 2: Verify raw metrics**

Wait ~30 seconds, then query MongoDB (from a `mongosh` session or Compass against `monitoring` DB):
`db.metric.find({ serverId: "<id>" }).sort({ ts: -1 }).limit(5)`
Expected: 5 documents, one per ~15s tick, each with `payload.cpu.usage`, `payload.memory.usedPercent`, `payload.disk`, `payload.network`, `payload.processes` (top 10), `payload.os`.

- [ ] **Step 3: Verify server registration + heartbeat**

`db.server.find({ _id: "<id>" })`
Expected: `hostname`, `osInfo`, `status: "active"`, and `lastSeenAt` within the last 60s.

- [ ] **Step 4: Verify rollups**

Wait ~1 minute (first rollup window), then:
`db.metric_rollup.find({ serverId: "<id>", bucket: "1m" }).sort({ startAt: -1 }).limit(5)`
Expected: at least 1 doc with `avgCpu`, `avgMem`, `avgDisk`, `maxCpu`, `netRx`, `netTx`.

- [ ] **Step 5: Verify alert evaluation**

Lower a threshold (e.g. CPU) below the current reading and wait one tick, then check:
`db.alert.find({ serverId: "<id>", status: "triggered" })`
Expected: at least 1 doc. Restore the threshold to normal; within ~15s the doc's `status` flips to `resolved`.

- [ ] **Step 6: Verify config sync**

Update `db.alert_config` thresholds directly (or via a future tRPC endpoint), then check the agent log picks it up within 5 minutes:
`journalctl -u vpsentinel-agent -n 20`
Expected: a line like `[sync] alert config updated: cpu=...`.

- [ ] **Step 7: Verify TTL indexes**

Run: `bun run deploy:ttl` again (idempotent) and confirm no errors. Optionally inspect indexes:
`db.metric.getIndexes()` — expected a TTL index on `ts` with `expireAfterSeconds: 604800`.

- [ ] **Step 8: Full gates + full test suite**

Run: `bun test agent/` then `bun run lint --write` then `bunx tsc --noEmit`
Expected: all agent tests pass; lint + tsc exit 0.

- [ ] **Step 9: Final commit (if any leftover changes)**

```bash
git add -A
git commit -m "chore(agent): final verification tweaks" # only if there are changes
```

---

## Self-Review Notes

- Spec §4 decisions 5-8 (collection scope, interval/retention, systeminformation, config sync) → Tasks 3-7.
- Spec §7 (schema) → Task 9 Step 1. §8 (TTL) → Task 9 Steps 3-4.
- Spec §9 (payload shape) → Task 3 (`buildPayload`).
- Spec §11 (agent modules: config/collector/rollup/alerts/db/sync/heartbeat/index) → Tasks 2-7 (one task per module + index).
- Spec §6 flow (register → install → start → collect → rollup → alert) → Tasks 9-11.
- Spec §10 (security: restricted Mongo user, 0600 config) → Task 10 writes `config.json` with `chmod 600`; restricted-user URI deferred to production hardening.
- Spec §12 (error handling) → Task 7 (`tick` try/catch, heartbeat error swallow, sync error log) + systemd `Restart=always` in Task 10.
- Spec §13 (acceptance criteria) → Task 11 steps 2-7 map 1:1 to the criteria.
- Spec §14 (risks) — data volume mitigated by TTL (Task 9); crash mitigated by systemd (Task 10).

## Open Questions / Notes for the implementer

- `curl | bash` one-liner installer (spec §6 step 2) is **not** implemented in this plan — `deploy-agent.ts` replaces it for now. The one-liner can be added in a later cycle that serves the bundle + installer from the web app.
- Agent uses the same `DATABASE_URL` as the web app (spec §10's restricted user is production hardening).
- If `systeminformation`'s `cpus` shape differs in the installed version, adjust `buildPayload` + its tests accordingly (fixtures use the documented shape).
