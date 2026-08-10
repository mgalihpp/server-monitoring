# Dashboard Monitoring Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the VPSentinel monitoring dashboard (iterasi 1): server list page + per-server detail page with live metric cards, time-range picker, trend charts, and top processes — all reading real agent data from MongoDB via a new tRPC router.

**Architecture:** A new `server` + `metrics` tRPC router reads Prisma models (`Server`, `Metric`, `MetricRollup`, `AlertConfig`). Pages are server components that SSR-prefetch via `getServerTrpc()` and hand `initialData` to client components. Client components poll with React Query: live data every 10s, charts every 30s. Status/format/payload helpers are pure functions in `features/server/lib/` with bun unit tests. shadcn `Sidebar` provides navigation; shadcn `ChartContainer` + recharts v3 render charts.

**Tech Stack:** Next.js 16 App Router · React 19 · tRPC v11 + superjson · Prisma 6 (MongoDB) · React Query v5 · shadcn/ui (Sidebar, Card, Badge, Progress, Select, Table, Skeleton, Chart) · recharts 3.8.0 · lucide-react · bun

## Global Constraints

- Package manager is **bun** only. Install with `bun add`, never npm/yarn.
- After writing/editing any code ALWAYS run both gates: `bun run lint --write` (biome, auto-fix) and `bunx tsc --noEmit`.
- Unit tests use bun's built-in runner (`bun:test`); test files need `/// <reference types="bun-types" />`. Run with `bun test features/server/lib/`.
- All tRPC procedures are `protectedProcedure`. Server ownership check: `Server.userId === ctx.session.user.id`; non-owned server → `TRPCError({ code: "NOT_FOUND" })` (never leak existence).
- Do NOT modify `app/page.tsx`, `prisma/schema.prisma`, or `.env`. Do NOT edit files under `components/ui/`.
- Biome style: 2-space indent, double quotes, semicolons, organized imports.
- zod v4 top-level APIs (`z.enum`, `z.object`, `z.string()`).

---

### Task 1: `features/server/lib/status.ts` + unit tests

Pure helpers for server status and value formatting. No React, no DB — fully unit-testable.

**Files:**
- Create: `features/server/lib/status.ts`
- Test: `features/server/lib/status.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `type ServerStatus = "online" | "stale" | "offline"`
  - `serverStatus(lastSeenAt: Date | null, now?: Date): ServerStatus`
  - `formatBytes(bytes: number): string` → `"1.5 GiB"`
  - `formatRate(bytesPerSec: number): string` → `"1.2 MB/s"`
  - `formatDuration(totalSeconds: number): string` → `"3d 4h 12m"`
  - These are consumed by `metrics.ts` (Task 2 does not need them), the tRPC router (Task 3), and all dashboard components (Tasks 4-7).

- [ ] **Step 1: Write the failing test** `features/server/lib/status.test.ts`

```ts
/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test";
import {
  formatBytes,
  formatDuration,
  formatRate,
  serverStatus,
  type ServerStatus,
} from "./status";

describe("serverStatus", () => {
  const now = new Date("2026-08-10T12:00:00Z");

  test("null lastSeenAt is offline", () => {
    expect(serverStatus(null, now)).toBe("offline");
  });

  test("recent heartbeat is online", () => {
    const seen = new Date("2026-08-10T11:59:30Z");
    expect(serverStatus(seen, now)).toBe("online");
  });

  test("2-5 minutes ago is stale", () => {
    const seen = new Date("2026-08-10T11:57:00Z");
    expect(serverStatus(seen, now)).toBe("stale");
  });

  test("older than 5 minutes is offline", () => {
    const seen = new Date("2026-08-10T11:50:00Z");
    expect(serverStatus(seen, now)).toBe("offline");
  });

  test("boundary at exactly 2 minutes is stale", () => {
    const seen = new Date("2026-08-10T11:58:00Z");
    expect(serverStatus(seen, now)).toBe("stale");
  });
});

describe("formatBytes", () => {
  test("zero", () => expect(formatBytes(0)).toBe("0 B"));
  test("bytes", () => expect(formatBytes(512)).toBe("512 B"));
  test("kibibytes", () => expect(formatBytes(1024)).toBe("1 KiB"));
  test("mebibytes with decimal", () => expect(formatBytes(1536 * 1024)).toBe("1.5 MiB"));
  test("gibibytes", () => expect(formatBytes(2 * 1024 ** 3)).toBe("2 GiB"));
});

describe("formatRate", () => {
  test("appends /s", () => expect(formatRate(2048)).toBe("2 KiB/s"));
});

describe("formatDuration", () => {
  test("under a minute", () => expect(formatDuration(45)).toBe("45s"));
  test("minutes", () => expect(formatDuration(125)).toBe("2m 5s"));
  test("hours", () => expect(formatDuration(3725)).toBe("1h 2m 5s"));
  test("days", () => expect(formatDuration(3 * 86400 + 4 * 3600 + 12 * 60)).toBe("3d 4h 12m"));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test features/server/lib/status.test.ts`
Expected: FAIL — module `./status` not found.

- [ ] **Step 3: Write `features/server/lib/status.ts`**

```ts
export type ServerStatus = "online" | "stale" | "offline";

const ONLINE_WINDOW_MS = 2 * 60 * 1000;
const STALE_WINDOW_MS = 5 * 60 * 1000;

export function serverStatus(
  lastSeenAt: Date | null,
  now: Date = new Date(),
): ServerStatus {
  if (!lastSeenAt) return "offline";
  const elapsedMs = now.getTime() - lastSeenAt.getTime();
  if (elapsedMs < ONLINE_WINDOW_MS) return "online";
  if (elapsedMs < STALE_WINDOW_MS) return "stale";
  return "offline";
}

const BYTE_UNITS = ["B", "KiB", "MiB", "GiB", "TiB"] as const;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const i = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    BYTE_UNITS.length - 1,
  );
  const value = bytes / 1024 ** i;
  const rounded = value >= 10 || i === 0 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${rounded} ${BYTE_UNITS[i]}`;
}

export function formatRate(bytesPerSec: number): string {
  return `${formatBytes(bytesPerSec)}/s`;
}

export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s % 60}s`;
  return `${s}s`;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun test features/server/lib/status.test.ts`
Expected: PASS — all 12 assertions green.

- [ ] **Step 5: Commit**

```bash
git add features/server/lib/status.ts features/server/lib/status.test.ts
git commit -m "feat: add server status and formatting helpers"
```

---

### Task 2: `features/server/lib/metrics.ts` + unit tests

Defensive parser for the raw agent `Metric.payload` JSON into a typed, renderable view. Agent payload shape is defined in `agent/src/types.ts` (`MetricPayload`).

**Files:**
- Create: `features/server/lib/metrics.ts`
- Test: `features/server/lib/metrics.test.ts`

**Interfaces:**
- Consumes: nothing (parses `Prisma.JsonValue`).
- Produces:
  - `interface MetricProcess { pid: number; name: string; cpu: number; mem: number }`
  - `interface MetricView { cpuUsage: number; cpuLoad: number[]; cpuTemp: number | null; memUsedPercent: number; memTotal: number; memUsed: number; diskMax: number; disk: Array<{ fs: string; mount: string; size: number; used: number; usePercent: number }>; netRx: number; netTx: number; connections: { tcp: number; udp: number }; uptime: number; processes: MetricProcess[]; os: { hostname: string; distro: string; release: string; arch: string; kernel: string } | null }`
  - `parseMetric(payload: Prisma.JsonValue | null | undefined): MetricView | null` — returns `null` for non-object payloads; every field read defensively with numeric defaults.
  - `topProcesses(view: MetricView, n?: number): MetricProcess[]` — processes sorted by `cpu` desc, first `n` (default 5).
  - Consumed by the tRPC router (Task 3) and dashboard components (Tasks 5-7).

- [ ] **Step 1: Write the failing test** `features/server/lib/metrics.test.ts`

```ts
/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test";
import { parseMetric, topProcesses, type MetricView } from "./metrics";

const payload = {
  cpu: { usage: 42.5, load: [1.1, 0.9, 0.8], temp: 61.2, perCore: [40, 45] },
  memory: {
    total: 8 * 1024 ** 3,
    used: 4 * 1024 ** 3,
    usedPercent: 50,
    swap: 2 * 1024 ** 3,
    swapUsedPercent: 10,
  },
  disk: [
    { fs: "/dev/sda1", mount: "/", size: 10 * 1024 ** 3, used: 3 * 1024 ** 3, usePercent: 30 },
    { fs: "/dev/sdb1", mount: "/data", size: 20 * 1024 ** 3, used: 10 * 1024 ** 3, usePercent: 50 },
  ],
  network: { rxBytesPerSec: 1000, txBytesPerSec: 500, connections: { tcp: 12, udp: 3 } },
  processes: [
    { pid: 1, name: "node", cpu: 60, mem: 20 },
    { pid: 2, name: "nginx", cpu: 5, mem: 3 },
    { pid: 3, name: "sshd", cpu: 2, mem: 1 },
  ],
  uptime: 3600,
  os: { hostname: "stunob", distro: "Ubuntu", release: "24.04", arch: "x64", kernel: "6.8.0" },
};

describe("parseMetric", () => {
  test("parses a full payload", () => {
    const view = parseMetric(payload);
    expect(view).not.toBeNull();
    expect(view?.cpuUsage).toBe(42.5);
    expect(view?.cpuTemp).toBe(61.2);
    expect(view?.memUsedPercent).toBe(50);
    expect(view?.diskMax).toBe(50);
    expect(view?.disk).toHaveLength(2);
    expect(view?.netRx).toBe(1000);
    expect(view?.netTx).toBe(500);
    expect(view?.connections.tcp).toBe(12);
    expect(view?.uptime).toBe(3600);
    expect(view?.os?.distro).toBe("Ubuntu");
  });

  test("returns null for null payload", () => {
    expect(parseMetric(null)).toBeNull();
  });

  test("returns null for non-object payload", () => {
    expect(parseMetric("nope")).toBeNull();
  });

  test("tolerates missing fields with defaults", () => {
    const view = parseMetric({ cpu: {} });
    expect(view).not.toBeNull();
    expect(view?.cpuUsage).toBe(0);
    expect(view?.cpuLoad).toEqual([]);
    expect(view?.cpuTemp).toBeNull();
    expect(view?.disk).toEqual([]);
    expect(view?.diskMax).toBe(0);
    expect(view?.os).toBeNull();
  });
});

describe("topProcesses", () => {
  const view = parseMetric(payload) as MetricView;

  test("sorts by cpu desc", () => {
    const top = topProcesses(view);
    expect(top[0].name).toBe("node");
    expect(top[0].cpu).toBe(60);
  });

  test("respects n limit", () => {
    expect(topProcesses(view, 2)).toHaveLength(2);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test features/server/lib/metrics.test.ts`
Expected: FAIL — module `./metrics` not found.

- [ ] **Step 3: Write `features/server/lib/metrics.ts`**

```ts
import type { Prisma } from "@prisma/client";

export interface MetricProcess {
  pid: number;
  name: string;
  cpu: number;
  mem: number;
}

export interface MetricView {
  cpuUsage: number;
  cpuLoad: number[];
  cpuTemp: number | null;
  memUsedPercent: number;
  memTotal: number;
  memUsed: number;
  diskMax: number;
  disk: Array<{ fs: string; mount: string; size: number; used: number; usePercent: number }>;
  netRx: number;
  netTx: number;
  connections: { tcp: number; udp: number };
  uptime: number;
  processes: MetricProcess[];
  os: { hostname: string; distro: string; release: string; arch: string; kernel: string } | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function asNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function parseMetric(
  payload: Prisma.JsonValue | null | undefined,
): MetricView | null {
  const p = asRecord(payload);
  if (!p) return null;

  const cpu = asRecord(p.cpu);
  const memory = asRecord(p.memory);
  const network = asRecord(p.network);
  const os = asRecord(p.os);

  const disk = asArray(p.disk).map((item) => {
    const d = asRecord(item);
    return {
      fs: asString(d?.fs),
      mount: asString(d?.mount),
      size: asNumber(d?.size),
      used: asNumber(d?.used),
      usePercent: asNumber(d?.usePercent),
    };
  });

  const processes = asArray(p.processes).map((item) => {
    const pr = asRecord(item);
    return {
      pid: asNumber(pr?.pid),
      name: asString(pr?.name),
      cpu: asNumber(pr?.cpu),
      mem: asNumber(pr?.mem),
    };
  });

  return {
    cpuUsage: asNumber(cpu?.usage),
    cpuLoad: asArray(cpu?.load).map(asNumber),
    cpuTemp: typeof cpu?.temp === "number" ? (cpu.temp as number) : null,
    memUsedPercent: asNumber(memory?.usedPercent),
    memTotal: asNumber(memory?.total),
    memUsed: asNumber(memory?.used),
    diskMax: disk.reduce((max, d) => Math.max(max, d.usePercent), 0),
    disk,
    netRx: asNumber(network?.rxBytesPerSec),
    netTx: asNumber(network?.txBytesPerSec),
    connections: {
      tcp: asNumber(asRecord(network?.connections)?.tcp),
      udp: asNumber(asRecord(network?.connections)?.udp),
    },
    uptime: asNumber(p.uptime),
    processes,
    os: os
      ? {
          hostname: asString(os.hostname),
          distro: asString(os.distro),
          release: asString(os.release),
          arch: asString(os.arch),
          kernel: asString(os.kernel),
        }
      : null,
  };
}

export function topProcesses(view: MetricView, n = 5): MetricProcess[] {
  return [...view.processes]
    .sort((a, b) => b.cpu - a.cpu)
    .slice(0, n);
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun test features/server/lib/metrics.test.ts`
Expected: PASS — all assertions green.

- [ ] **Step 5: Commit**

```bash
git add features/server/lib/metrics.ts features/server/lib/metrics.test.ts
git commit -m "feat: add defensive metric payload parser"
```

---

### Task 3: tRPC routers `server` + `metrics`

Query procedures reading Prisma models, all protected and ownership-checked.

**Files:**
- Create: `server/trpc/routers/ownership.ts`
- Create: `server/trpc/routers/server-router.ts`
- Create: `server/trpc/routers/metrics-router.ts`
- Modify: `server/trpc/routers/_app.ts`

**Interfaces:**
- Consumes: `protectedProcedure`, `createTRPCRouter` from `@/server/trpc/trpc`; `parseMetric` from `@/features/server/lib/metrics` (Task 2); `serverStatus` from `@/features/server/lib/status` (Task 1); `ctx.prisma` and `ctx.session.user.id` from tRPC context.
- Produces:
  - `requireOwnedServer(ctx, serverId)` from `@/server/trpc/routers/ownership` — throws `TRPCError NOT_FOUND` if the server isn't owned by `ctx.session.user.id`; returns the `Server` row otherwise.
  - `server.list` → `ServerListItem[]` (`{ id, name, hostname, status, lastSeenAt, createdAt, latest: MetricView | null }`)
  - `server.detail` → `{ id, name, ipAddress, hostname, osInfo, status, lastSeenAt, createdAt, alertConfig, latest: MetricView | null }`
  - `metrics.latest` → `MetricView | null`
  - `metrics.series` → `Array<{ ts: Date; cpu: number; mem: number; disk: number; netRx: number; netTx: number }>`
  - `appRouter` extended with `server: serverRouter` and `metrics: metricsRouter` — consumed by all client components (Tasks 4-7) and SSR pages.

- [ ] **Step 1: Write `server/trpc/routers/ownership.ts`**

```ts
import type { PrismaClient } from "@prisma/client";
import { TRPCError } from "@trpc/server";

type OwnershipCtx = {
  prisma: PrismaClient;
  session: { user: { id: string } };
};

export async function requireOwnedServer(ctx: OwnershipCtx, serverId: string) {
  const server = await ctx.prisma.server.findFirst({
    where: { id: serverId, userId: ctx.session.user.id },
  });
  if (!server) {
    throw new TRPCError({ code: "NOT_FOUND" });
  }
  return server;
}
```

- [ ] **Step 2: Write `server/trpc/routers/server-router.ts`**

```ts
import { z } from "zod";
import { parseMetric } from "@/features/server/lib/metrics";
import { serverStatus } from "@/features/server/lib/status";
import { createTRPCRouter, protectedProcedure } from "@/server/trpc/trpc";
import { requireOwnedServer } from "./ownership";

export const serverRouter = createTRPCRouter({
  list: protectedProcedure.query(async ({ ctx }) => {
    const servers = await ctx.prisma.server.findMany({
      where: { userId: ctx.session.user.id },
      orderBy: { createdAt: "asc" },
    });

    const latestMetrics = await ctx.prisma.metric.findMany({
      where: { serverId: { in: servers.map((s) => s.id) } },
      orderBy: { ts: "desc" },
      distinct: ["serverId"],
    });
    const latestByServer = new Map(latestMetrics.map((m) => [m.serverId, m]));
    const now = new Date();

    return servers.map((server) => ({
      id: server.id,
      name: server.name,
      hostname: server.hostname,
      status: serverStatus(server.lastSeenAt, now),
      lastSeenAt: server.lastSeenAt,
      createdAt: server.createdAt,
      latest: parseMetric(latestByServer.get(server.id)?.payload),
    }));
  }),

  detail: protectedProcedure
    .input(z.object({ serverId: z.string().min(1) }))
    .query(async ({ ctx, input }) => {
      const server = await requireOwnedServer(ctx, input.serverId);
      const [alertConfig, latest] = await Promise.all([
        ctx.prisma.alertConfig.findUnique({
          where: { serverId: server.id },
        }),
        ctx.prisma.metric.findFirst({
          where: { serverId: server.id },
          orderBy: { ts: "desc" },
        }),
      ]);

      return {
        id: server.id,
        name: server.name,
        ipAddress: server.ipAddress,
        hostname: server.hostname,
        osInfo: server.osInfo,
        status: serverStatus(server.lastSeenAt),
        lastSeenAt: server.lastSeenAt,
        createdAt: server.createdAt,
        alertConfig,
        latest: parseMetric(latest?.payload),
      };
    }),
});
```

- [ ] **Step 3: Write `server/trpc/routers/metrics-router.ts`**

```ts
import { z } from "zod";
import { parseMetric } from "@/features/server/lib/metrics";
import { createTRPCRouter, protectedProcedure } from "@/server/trpc/trpc";
import { requireOwnedServer } from "./ownership";

export const rangeSchema = z.enum(["1h", "6h", "24h"]);
export type Range = z.infer<typeof rangeSchema>;

const RANGE_HOURS: Record<Range, number> = {
  "1h": 1,
  "6h": 6,
  "24h": 24,
};

const RANGE_BUCKET: Record<Range, "1m" | "5m"> = {
  "1h": "1m",
  "6h": "5m",
  "24h": "5m",
};

export const metricsRouter = createTRPCRouter({
  latest: protectedProcedure
    .input(z.object({ serverId: z.string().min(1) }))
    .query(async ({ ctx, input }) => {
      await requireOwnedServer(ctx, input.serverId);
      const latest = await ctx.prisma.metric.findFirst({
        where: { serverId: input.serverId },
        orderBy: { ts: "desc" },
      });
      return parseMetric(latest?.payload);
    }),

  series: protectedProcedure
    .input(
      z.object({
        serverId: z.string().min(1),
        range: rangeSchema,
      }),
    )
    .query(async ({ ctx, input }) => {
      await requireOwnedServer(ctx, input.serverId);
      const cutoff = new Date(
        Date.now() - RANGE_HOURS[input.range] * 3600 * 1000,
      );
      const targetBucket = RANGE_BUCKET[input.range];

      let rows = await ctx.prisma.metricRollup.findMany({
        where: {
          serverId: input.serverId,
          bucket: targetBucket,
          startAt: { gte: cutoff },
        },
        orderBy: { startAt: "asc" },
      });

      if (rows.length === 0) {
        const fallback = targetBucket === "1m" ? "5m" : "1m";
        rows = await ctx.prisma.metricRollup.findMany({
          where: {
            serverId: input.serverId,
            bucket: fallback,
            startAt: { gte: cutoff },
          },
          orderBy: { startAt: "asc" },
        });
      }

      return rows.map((r) => ({
        ts: r.startAt,
        cpu: r.avgCpu,
        mem: r.avgMem,
        disk: r.avgDisk,
        netRx: r.netRx,
        netTx: r.netTx,
      }));
    }),
});
```

- [ ] **Step 4: Modify `server/trpc/routers/_app.ts`** — add the two routers

```ts
import { authRouter } from "@/server/trpc/routers/auth-router";
import { metricsRouter } from "@/server/trpc/routers/metrics-router";
import { serverRouter } from "@/server/trpc/routers/server-router";
import {
  createTRPCRouter,
  protectedProcedure,
  publicProcedure,
} from "@/server/trpc/trpc";

export const appRouter = createTRPCRouter({
  /** Health check — available without authentication. */
  health: publicProcedure.query(() => {
    return { status: "ok" as const, timestamp: Date.now() };
  }),

  /** Returns the currently authenticated user. Requires a valid session. */
  me: protectedProcedure.query(({ ctx }) => {
    return ctx.session.user;
  }),

  account: authRouter,
  server: serverRouter,
  metrics: metricsRouter,
});

export type AppRouter = typeof appRouter;
```

- [ ] **Step 5: Typecheck + lint**

Run: `bun run lint --write` then `bunx tsc --noEmit`
Expected: both exit 0. (`z` import fix in Step 2 is included here.)

- [ ] **Step 6: Runtime smoke test**

Run: `bun run dev` (leave running), then in a second shell:

```bash
curl -s -o NUL -w "%{http_code}" "http://localhost:3000/api/trpc/server.list"
```

Expected: HTTP `401` (protected — no session cookie). Stop the dev server afterwards.

- [ ] **Step 7: Commit**

```bash
git add server/trpc/routers/ownership.ts server/trpc/routers/server-router.ts server/trpc/routers/metrics-router.ts server/trpc/routers/_app.ts
git commit -m "feat: add server and metrics trpc routers"
```

---

### Task 4: Dashboard layout + sidebar shell + status badge

Replaces the demo dashboard shell with a real app shell: `SidebarProvider` + `Sidebar` listing servers with live status, an inset content area, and a sign-out button.

**Files:**
- Create: `app/dashboard/layout.tsx`
- Create: `features/server/components/status-badge.tsx`
- Create: `features/server/components/dashboard-shell.tsx`

**Interfaces:**
- Consumes: `getServerTrpc` from `@/server/trpc/server`; `trpc.server.list` (Task 3); `ServerStatus` from Task 1; `authClient.signOut` from `@/features/auth/lib/auth-client`; shadcn `Sidebar*`, `Button`, `Skeleton`; lucide `Activity`.
- Produces:
  - `DashboardShell({ servers, children })` from `@/features/server/components/dashboard-shell` — client component rendering sidebar + `<SidebarInset>{children}</SidebarInset>`. Sidebar header shows app name; body lists servers as links to `/dashboard/[id]` with `StatusBadge`; footer has sign-out.
  - `StatusBadge({ status })` from `@/features/server/components/status-badge` — used by the shell and the server list (Task 5).
  - `app/dashboard/layout.tsx` — server component; auth-guards via `trpc.server.list()` (redirects to `/login` on UNAUTHORIZED), passes the result as `initialData` to `DashboardShell`.

- [ ] **Step 1: Write `features/server/components/status-badge.tsx`**

```tsx
import { Badge } from "@/components/ui/badge";
import type { ServerStatus } from "@/features/server/lib/status";
import { cn } from "@/lib/utils";

const STATUS_STYLES: Record<ServerStatus, string> = {
  online: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  stale: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  offline: "bg-zinc-500/10 text-zinc-600 dark:text-zinc-400",
};

export function StatusBadge({ status }: { status: ServerStatus }) {
  return (
    <Badge variant="secondary" className={cn(STATUS_STYLES[status])}>
      {status}
    </Badge>
  );
}
```

- [ ] **Step 2: Write `features/server/components/dashboard-shell.tsx`**

```tsx
"use client";

import { Activity, LayoutDashboard, Server } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { authClient } from "@/features/auth/lib/auth-client";
import { StatusBadge } from "@/features/server/components/status-badge";
import { trpc, type RouterOutputs } from "@/lib/trpc/client";

type ServerListItem = RouterOutputs["server"]["list"][number];

export function DashboardShell({
  servers,
  children,
}: {
  servers: ServerListItem[];
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();

  const serversQuery = trpc.server.list.useQuery(undefined, {
    initialData: servers,
    refetchInterval: 10_000,
  });

  const handleSignOut = () => {
    startTransition(async () => {
      await authClient.signOut();
      toast.success("Signed out.");
      router.push("/login");
      router.refresh();
    });
  };

  return (
    <SidebarProvider>
      <Sidebar>
        <SidebarHeader>
          <div className="flex items-center gap-2 px-2 py-1 font-semibold">
            <Activity className="size-4" />
            VPSentinel
          </div>
        </SidebarHeader>
        <SidebarContent>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                isActive={pathname === "/dashboard"}
              >
                <Link href="/dashboard">
                  <LayoutDashboard />
                  <span>Dashboard</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
          <div className="px-3 pt-4 pb-2 text-xs font-medium text-muted-foreground">
            Servers
          </div>
          <SidebarMenu>
            {serversQuery.data?.map((server) => (
              <SidebarMenuItem key={server.id}>
                <SidebarMenuButton
                  asChild
                  isActive={pathname === `/dashboard/${server.id}`}
                >
                  <Link href={`/dashboard/${server.id}`}>
                    <Server />
                    <span className="truncate">{server.name}</span>
                    <StatusBadge status={server.status} />
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarContent>
        <SidebarFooter>
          <Button
            variant="ghost"
            className="w-full justify-start"
            onClick={handleSignOut}
            disabled={isPending}
          >
            {isPending ? "Signing out…" : "Sign out"}
          </Button>
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <SidebarInset>
        <header className="flex h-14 items-center gap-2 border-b px-4">
          <SidebarTrigger />
        </header>
        <main className="flex flex-1 flex-col gap-6 p-6">{children}</main>
      </SidebarInset>
    </SidebarProvider>
  );
}
```

- [ ] **Step 3: Write `app/dashboard/layout.tsx`**

```tsx
import { redirect } from "next/navigation";
import { DashboardShell } from "@/features/server/components/dashboard-shell";
import { getServerTrpc } from "@/server/trpc/server";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const trpc = await getServerTrpc();

  let servers: Awaited<ReturnType<typeof trpc.server.list>> = [];
  try {
    servers = await trpc.server.list();
  } catch {
    redirect("/login");
  }

  return <DashboardShell servers={servers}>{children}</DashboardShell>;
}
```

- [ ] **Step 4: Typecheck + lint**

Run: `bun run lint --write` then `bunx tsc --noEmit`
Expected: both exit 0.

- [ ] **Step 5: Commit**

```bash
git add app/dashboard/layout.tsx features/server/components/status-badge.tsx features/server/components/dashboard-shell.tsx
git commit -m "feat: add dashboard layout with server sidebar"
```

---

### Task 5: Server list page (`/dashboard`)

Replaces the demo `dashboard-client.tsx` page with the real server grid.

**Files:**
- Create: `features/server/components/server-list.tsx`
- Modify: `app/dashboard/page.tsx` (rewrite)
- Delete: `app/dashboard/dashboard-client.tsx`

**Interfaces:**
- Consumes: `getServerTrpc` from `@/server/trpc/server`; `trpc.server.list` (Task 3); `StatusBadge` (Task 4); `formatRate` (Task 1); `parseMetric` helpers via the list item's `latest` (already parsed server-side); shadcn `Card`, `Skeleton`; lucide `Cpu`, `MemoryStick`, `HardDrive`, `Network`, `ArrowRight`.
- Produces: `/dashboard` route. Server component SSR-prefetches `server.list`, renders `<ServerList initialData={servers} />`; empty state when no servers; grid of server cards linking to `/dashboard/[id]`.

- [ ] **Step 1: Write `features/server/components/server-list.tsx`**

```tsx
"use client";

import { ArrowRight, Cpu, HardDrive, MemoryStick, Network } from "lucide-react";
import Link from "next/link";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/features/server/components/status-badge";
import { formatRate } from "@/features/server/lib/status";
import { trpc, type RouterOutputs } from "@/lib/trpc/client";

type ServerListItem = RouterOutputs["server"]["list"][number];

function MiniStat({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-muted-foreground">{icon}</span>
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="font-mono text-sm font-medium">{value}</p>
      </div>
    </div>
  );
}

export function ServerList({ initialData }: { initialData: ServerListItem[] }) {
  const servers = trpc.server.list.useQuery(undefined, {
    initialData,
    refetchInterval: 10_000,
  });
  const rows = servers.data ?? [];

  if (servers.isLoading) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-40" />
        ))}
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Belum ada server</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Jalankan{" "}
          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
            bun run deploy:agent
          </code>{" "}
          untuk mendaftarkan VPS pertama kamu.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((server) => (
        <Link
          key={server.id}
          href={`/dashboard/${server.id}`}
          className="group"
        >
          <Card className="h-full transition-colors group-hover:border-primary/50">
            <CardHeader className="flex flex-row items-start justify-between gap-2">
              <div className="min-w-0">
                <CardTitle className="truncate text-base">
                  {server.name}
                </CardTitle>
                <p className="mt-1 truncate font-mono text-xs text-muted-foreground">
                  {server.hostname ?? server.id}
                </p>
              </div>
              <StatusBadge status={server.status} />
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-3 text-sm">
              <MiniStat
                label="CPU"
                value={server.latest ? `${Math.round(server.latest.cpuUsage)}%` : "—"}
                icon={<Cpu className="size-4" />}
              />
              <MiniStat
                label="Memory"
                value={server.latest ? `${Math.round(server.latest.memUsedPercent)}%` : "—"}
                icon={<MemoryStick className="size-4" />}
              />
              <MiniStat
                label="Disk"
                value={server.latest ? `${Math.round(server.latest.diskMax)}%` : "—"}
                icon={<HardDrive className="size-4" />}
              />
              <MiniStat
                label="Net"
                value={server.latest ? formatRate(server.latest.netRx + server.latest.netTx) : "—"}
                icon={<Network className="size-4" />}
              />
            </CardContent>
            <CardContent className="pt-2">
              <span className="flex items-center gap-1 text-xs text-muted-foreground group-hover:text-foreground">
                Lihat detail
                <ArrowRight className="size-3 transition-transform group-hover:translate-x-0.5" />
              </span>
            </CardContent>
          </Card>
        </Link>
      ))}
    </div>
  );
}
```

- [ ] **Step 2: Rewrite `app/dashboard/page.tsx`**

```tsx
import { redirect } from "next/navigation";
import { ServerList } from "@/features/server/components/server-list";
import { getServerTrpc } from "@/server/trpc/server";

export default async function DashboardPage() {
  const trpc = await getServerTrpc();

  let servers: Awaited<ReturnType<typeof trpc.server.list>> = [];
  try {
    servers = await trpc.server.list();
  } catch {
    redirect("/login");
  }

  return <ServerList initialData={servers} />;
}
```

- [ ] **Step 3: Delete the old demo client**

```bash
git rm app/dashboard/dashboard-client.tsx
```

Verify nothing else imports it: `rg "dashboard-client" app features server` → no matches.

- [ ] **Step 4: Typecheck + lint**

Run: `bun run lint --write` then `bunx tsc --noEmit`
Expected: both exit 0.

- [ ] **Step 5: Runtime smoke test**

Run: `bun run dev`, open `http://localhost:3000/dashboard` while logged in. Expected: sidebar lists servers; empty state card when no servers exist; server cards show status badges and live stats. Logged-out visits redirect to `/login`. Stop the dev server.

- [ ] **Step 6: Commit**

```bash
git add app/dashboard/page.tsx features/server/components/server-list.tsx
git commit -m "feat: add server list dashboard page"
```

---

### Task 6: Chart + top-processes presentational components

Reusable chart components (shadcn `ChartContainer` + recharts v3) and the top-processes table. Pure presentational — take data via props.

**Files:**
- Create: `features/server/components/series-charts.tsx`
- Create: `features/server/components/top-processes.tsx`

**Interfaces:**
- Consumes: `formatRate` (Task 1); `MetricProcess` from `@/features/server/lib/metrics` (Task 2); shadcn `Card`, `ChartContainer`, `ChartTooltip`, `ChartTooltipContent`, `Table*`; recharts `AreaChart`, `Area`, `LineChart`, `Line`, `XAxis`, `YAxis`, `CartesianGrid`.
- Produces:
  - `SeriesCharts({ data })` from `@/features/server/components/series-charts` where `data` matches `RouterOutputs["metrics"]["series"]` (`Array<{ ts: Date; cpu: number; mem: number; disk: number; netRx: number; netTx: number }>`). Renders a 2×2 grid: CPU, Memory, Disk (area charts, 0–100%), Network (Rx/Tx lines, rate axis). Renders a "Menunggu data…" placeholder card when `data` is empty.
  - `TopProcesses({ processes })` from `@/features/server/components/top-processes` — table of PID/name/CPU%/mem% (sorted, top N). Returns `null` when `processes` is empty.
  - Consumed by the server detail page (Task 7).

- [ ] **Step 1: Write `features/server/components/series-charts.tsx`**

```tsx
"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  XAxis,
  YAxis,
} from "recharts";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { formatRate } from "@/features/server/lib/status";
import type { RouterOutputs } from "@/lib/trpc/client";

export type SeriesPoint = RouterOutputs["metrics"]["series"][number];

const timeFormatter = (value: string | number | Date) =>
  new Date(value).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

const cpuConfig = { cpu: { label: "CPU", color: "hsl(var(--chart-1))" } } satisfies ChartConfig;
const memConfig = { mem: { label: "Memory", color: "hsl(var(--chart-2))" } } satisfies ChartConfig;
const diskConfig = { disk: { label: "Disk", color: "hsl(var(--chart-3))" } } satisfies ChartConfig;
const netConfig = {
  rx: { label: "In", color: "hsl(var(--chart-1))" },
  tx: { label: "Out", color: "hsl(var(--chart-4))" },
} satisfies ChartConfig;

function PercentChart({
  data,
  config,
  dataKey,
  title,
}: {
  data: SeriesPoint[];
  config: ChartConfig;
  dataKey: "cpu" | "mem" | "disk";
  title: string;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <ChartContainer config={config} className="h-48">
          <AreaChart data={data} margin={{ left: 12, right: 12 }}>
            <defs>
              <linearGradient
                id={`fill-${dataKey}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="5%" stopColor={`var(--color-${dataKey})`} stopOpacity={0.35} />
                <stop offset="95%" stopColor={`var(--color-${dataKey})`} stopOpacity={0.05} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="ts"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              tickFormatter={timeFormatter}
              minTickGap={32}
            />
            <YAxis
              domain={[0, 100]}
              tickLine={false}
              axisLine={false}
              tickMargin={8}
            />
            <ChartTooltip content={<ChartTooltipContent />} />
            <Area
              dataKey={dataKey}
              type="monotone"
              stroke={`var(--color-${dataKey})`}
              fill={`url(#fill-${dataKey})`}
              strokeWidth={2}
            />
          </AreaChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}

function NetworkChart({ data }: { data: SeriesPoint[] }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium">Network</CardTitle>
      </CardHeader>
      <CardContent>
        <ChartContainer config={netConfig} className="h-48">
          <LineChart data={data} margin={{ left: 12, right: 12 }}>
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="ts"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              tickFormatter={timeFormatter}
              minTickGap={32}
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              width={64}
              tickFormatter={(value: number) => formatRate(value)}
            />
            <ChartTooltip content={<ChartTooltipContent />} />
            <Line dataKey="rx" type="monotone" stroke="var(--color-rx)" strokeWidth={2} dot={false} />
            <Line dataKey="tx" type="monotone" stroke="var(--color-tx)" strokeWidth={2} dot={false} />
          </LineChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}

export function SeriesCharts({ data }: { data: SeriesPoint[] }) {
  if (data.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">Grafik</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Menunggu data…
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <PercentChart data={data} config={cpuConfig} dataKey="cpu" title="CPU" />
      <PercentChart data={data} config={memConfig} dataKey="mem" title="Memory" />
      <PercentChart data={data} config={diskConfig} dataKey="disk" title="Disk" />
      <NetworkChart data={data} />
    </div>
  );
}
```

- [ ] **Step 2: Write `features/server/components/top-processes.tsx`**

```tsx
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { MetricProcess } from "@/features/server/lib/metrics";

export function TopProcesses({ processes }: { processes: MetricProcess[] }) {
  if (processes.length === 0) return null;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium">Top Processes</CardTitle>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>PID</TableHead>
              <TableHead>Name</TableHead>
              <TableHead className="text-right">CPU</TableHead>
              <TableHead className="text-right">Mem</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {processes.map((process) => (
              <TableRow key={process.pid}>
                <TableCell className="font-mono text-xs">
                  {process.pid}
                </TableCell>
                <TableCell className="font-medium">{process.name}</TableCell>
                <TableCell className="text-right font-mono text-xs">
                  {process.cpu.toFixed(1)}%
                </TableCell>
                <TableCell className="text-right font-mono text-xs">
                  {process.mem.toFixed(1)}%
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
```

- [ ] **Step 3: Typecheck + lint**

Run: `bun run lint --write` then `bunx tsc --noEmit`
Expected: both exit 0.

- [ ] **Step 4: Commit**

```bash
git add features/server/components/series-charts.tsx features/server/components/top-processes.tsx
git commit -m "feat: add series charts and top-processes components"
```

---

### Task 7: Server detail page (`/dashboard/[serverId]`)

Composes live cards, range picker, charts, and top processes for one server.

**Files:**
- Create: `app/dashboard/[serverId]/page.tsx`
- Create: `features/server/components/server-detail.tsx`

**Interfaces:**
- Consumes: `getServerTrpc` from `@/server/trpc/server`; `trpc.server.detail`, `trpc.metrics.latest`, `trpc.metrics.series`, `trpc.server.list` (Task 3); `StatusBadge` (Task 4); `SeriesCharts`, `SeriesPoint` (Task 6); `TopProcesses` (Task 6); `formatBytes`, `formatDuration`, `formatRate` (Task 1); `topProcesses` from `@/features/server/lib/metrics` (Task 2); shadcn `Card`, `Button`, `Progress`, `Select*`, `Skeleton`; lucide `Cpu`, `MemoryStick`, `HardDrive`, `Network`.
- Produces: `/dashboard/[serverId]` route. Server component SSR-prefetches `server.detail` + `metrics.series` (range `1h`); renders `<ServerDetail serverId initialDetail initialSeries />`. Client component polls `detail`/`latest` every 10s and `series` every 30s; renders header (hostname, OS, uptime, status badge, server switcher), 4 live cards, range picker, charts, top processes. Non-owned/missing server → `notFound()`.

- [ ] **Step 1: Write `app/dashboard/[serverId]/page.tsx`**

```tsx
import { notFound, redirect } from "next/navigation";
import { ServerDetail } from "@/features/server/components/server-detail";
import { getServerTrpc } from "@/server/trpc/server";

export default async function ServerDetailPage({
  params,
}: {
  params: Promise<{ serverId: string }>;
}) {
  const { serverId } = await params;
  const trpc = await getServerTrpc();

  let detail: Awaited<ReturnType<typeof trpc.server.detail>>;
  try {
    detail = await trpc.server.detail({ serverId });
  } catch (error) {
    const code = (error as { data?: { code?: string } }).data?.code;
    if (code === "UNAUTHORIZED") redirect("/login");
    notFound();
  }

  const initialSeries = await trpc.metrics.series({
    serverId,
    range: "1h",
  });

  return (
    <ServerDetail
      serverId={serverId}
      initialDetail={detail}
      initialSeries={initialSeries}
    />
  );
}
```

- [ ] **Step 2: Write `features/server/components/server-detail.tsx`**

```tsx
"use client";

import {
  Cpu,
  HardDrive,
  MemoryStick,
  Network,
} from "lucide-react";
import { notFound, useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/features/server/components/status-badge";
import {
  SeriesCharts,
  type SeriesPoint,
} from "@/features/server/components/series-charts";
import { TopProcesses } from "@/features/server/components/top-processes";
import { topProcesses } from "@/features/server/lib/metrics";
import { formatBytes, formatDuration, formatRate } from "@/features/server/lib/status";
import { trpc, type RouterOutputs } from "@/lib/trpc/client";

type Detail = RouterOutputs["server"]["detail"];
type Range = "1h" | "6h" | "24h";

const RANGES: Array<{ value: Range; label: string }> = [
  { value: "1h", label: "1h" },
  { value: "6h", label: "6h" },
  { value: "24h", label: "24h" },
];

function LiveCard({
  icon,
  label,
  value,
  sub,
  percent,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub?: string;
  percent?: number;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-sm font-medium">
          {icon}
          {label}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <span className="font-mono text-2xl font-semibold">{value}</span>
        {sub ? (
          <span className="text-xs text-muted-foreground">{sub}</span>
        ) : null}
        {typeof percent === "number" ? <Progress value={percent} /> : null}
      </CardContent>
    </Card>
  );
}

export function ServerDetail({
  serverId,
  initialDetail,
  initialSeries,
}: {
  serverId: string;
  initialDetail: Detail;
  initialSeries: SeriesPoint[];
}) {
  const router = useRouter();
  const [range, setRange] = useState<Range>("1h");

  const detailQuery = trpc.server.detail.useQuery(
    { serverId },
    { initialData: initialDetail, refetchInterval: 10_000 },
  );
  const latestQuery = trpc.metrics.latest.useQuery(
    { serverId },
    { refetchInterval: 10_000 },
  );
  const seriesQuery = trpc.metrics.series.useQuery(
    { serverId, range },
    {
      initialData: range === "1h" ? initialSeries : undefined,
      refetchInterval: 30_000,
    },
  );
  const serversQuery = trpc.server.list.useQuery(undefined, {
    refetchInterval: 10_000,
  });

  const detail = detailQuery.data;
  if (!detail) notFound();

  const latest = latestQuery.data ?? detail.latest;
  const series = seriesQuery.data ?? [];
  const memory =
    latest && latest.memTotal > 0
      ? `${formatBytes(latest.memUsed)} / ${formatBytes(latest.memTotal)}`
      : undefined;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold">{detail.name}</h1>
            <StatusBadge status={detail.status} />
          </div>
          <p className="mt-1 font-mono text-sm text-muted-foreground">
            {latest?.os?.hostname ?? detail.hostname ?? detail.id}
            {latest?.os ? ` · ${latest.os.distro} ${latest.os.release} (${latest.os.arch})` : ""}
            {latest ? ` · up ${formatDuration(latest.uptime)}` : ""}
          </p>
        </div>
        <Select
          value={serverId}
          onValueChange={(value) => router.push(`/dashboard/${value}`)}
        >
          <SelectTrigger className="w-56">
            <SelectValue placeholder="Pilih server" />
          </SelectTrigger>
          <SelectContent>
            {serversQuery.data?.map((server) => (
              <SelectItem key={server.id} value={server.id}>
                {server.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {latest ? (
          <>
            <LiveCard
              icon={<Cpu className="size-4" />}
              label="CPU"
              value={`${Math.round(latest.cpuUsage)}%`}
              percent={Math.round(latest.cpuUsage)}
            />
            <LiveCard
              icon={<MemoryStick className="size-4" />}
              label="Memory"
              value={`${Math.round(latest.memUsedPercent)}%`}
              sub={memory}
              percent={Math.round(latest.memUsedPercent)}
            />
            <LiveCard
              icon={<HardDrive className="size-4" />}
              label="Disk"
              value={`${Math.round(latest.diskMax)}%`}
              sub={latest.disk.length ? `${latest.disk.length} mount(s)` : undefined}
              percent={Math.round(latest.diskMax)}
            />
            <LiveCard
              icon={<Network className="size-4" />}
              label="Network"
              value={`${formatRate(latest.netRx)} ↓`}
              sub={`${formatRate(latest.netTx)} ↑`}
            />
          </>
        ) : (
          Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-36" />
          ))
        )}
      </div>

      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Grafik</h2>
        <div className="flex gap-1">
          {RANGES.map((r) => (
            <Button
              key={r.value}
              variant={range === r.value ? "default" : "outline"}
              size="sm"
              onClick={() => setRange(r.value)}
            >
              {r.label}
            </Button>
          ))}
        </div>
      </div>

      <SeriesCharts data={series} />

      {latest ? <TopProcesses processes={topProcesses(latest)} /> : null}
    </div>
  );
}
```

- [ ] **Step 3: Typecheck + lint**

Run: `bun run lint --write` then `bunx tsc --noEmit`
Expected: both exit 0.

- [ ] **Step 4: Runtime smoke test**

Run: `bun run dev`. With a real server registered (created via `bun run deploy:agent`), open `/dashboard/<serverId>`:
1. Header shows hostname/OS/uptime + status badge; server switcher lists all servers.
2. Live cards show CPU/memory/disk/network and update within ~10s.
3. Range buttons switch 1h/6h/24h and charts re-fetch; 1h shows `1m` bucket, 6h/24h show `5m` bucket.
4. Charts render areas/lines; empty server shows "Menunggu data…".
5. A bogus `/dashboard/does-not-exist` → 404 page (notFound).
Stop the dev server.

- [ ] **Step 5: Commit**

```bash
git add "app/dashboard/[serverId]/page.tsx" features/server/components/server-detail.tsx
git commit -m "feat: add server detail page with live metrics and charts"
```

---

### Task 8: Full verification pass

**Files:** none (verification only).

**Interfaces:** Exercises every task end-to-end.

- [ ] **Step 1: Run all unit tests**

Run: `bun test features/server/lib/`
Expected: PASS — `status.test.ts` (12 assertions) + `metrics.test.ts` (all green).

- [ ] **Step 2: Lint + typecheck**

Run: `bun run lint --write` then `bunx tsc --noEmit`
Expected: both exit 0.

- [ ] **Step 3: Full build**

Run: `bun run build`
Expected: production build succeeds with no type errors. (`next build` runs its own typecheck.)

- [ ] **Step 4: End-to-end manual check**

Run: `bun run dev`. Verify all acceptance criteria:
1. `/dashboard` lists the user's servers with correct status badges (online <2m, stale 2–5m, offline >5m).
2. `/dashboard/[id]` shows header (hostname/OS/uptime), 4 live cards, range picker, 4 trend charts, top processes from real agent data.
3. Live cards & status refresh every 10s; charts every 30s.
4. Range picker switches 1h/6h/24h with correct bucket (`1m` / `5m`).
5. Non-owned/missing server → 404.
6. Empty state when no servers.
7. Light + dark mode both render correctly (toggle via the existing theme setup).
Stop the dev server.

- [ ] **Step 5: Final commit if any fixes were needed**

```bash
git add -A
git commit -m "fix: address verification findings"
```

---

## Self-Review Notes

- Spec §4 (routing/layout) → Task 4 (layout/sidebar), Task 5 (list page), Task 7 (detail page).
- Spec §5 (tRPC router) → Task 3 (`server.list`, `server.detail`, `metrics.latest`, `metrics.series`, ownership check, status calc, range/bucket mapping, bucket fallback).
- Spec §5.1 (status) → Task 1 (`serverStatus`), Task 4 (`StatusBadge`).
- Spec §5.2 (range & bucket) → Task 3 (`RANGE_HOURS`/`RANGE_BUCKET`, fallback query).
- Spec §6.1 (server list UI) → Task 5.
- Spec §6.2 (detail UI) → Tasks 6 (charts/top-processes) + 7 (composition, header, live cards, range picker).
- Spec §7 (data flow & polling) → Task 5 & Task 7 (SSR `initialData`, `refetchInterval` 10s/30s).
- Spec §8 (error handling) → Task 3 (NOT_FOUND), Task 5 & Task 7 (`notFound()`/redirect), Task 6 (empty series placeholder).
- Spec §9 (testing) → Tasks 1-2 (unit tests), Task 8 (verification).
- Spec §10 (acceptance criteria) → Task 8 Step 4 mapped 1:1.
