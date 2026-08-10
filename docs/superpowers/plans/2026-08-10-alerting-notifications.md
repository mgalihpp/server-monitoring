# Alerting & Notifications Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tambahkan halaman Alerts (kelola threshold + riwayat) dan notifikasi Telegram (threshold, offline/online, digest harian) yang dijadwalkan via GitHub Actions.

**Architecture:** Web app (Next.js) membaca/menulis `Alert` + `AlertConfig` via Prisma. Agent tetap evaluasi threshold; `notified` flag pada `Alert` dipakai web untuk mengirim Telegram sekali. Route handler `POST /api/cron` (diproteksi `CRON_SECRET`) menjalankan job `alerts` (tiap 5 menit: deteksi offline + kirim alert yang belum ter-notif) dan job `digest` (harian 07:00 UTC). GitHub Actions sebagai scheduler. UI Alerts adalah Accordion per server di halaman `/alerts`, berbagi `DashboardShell`.

**Tech Stack:** Next.js 16 App Router · tRPC v11 · Prisma (MongoDB) · react-hook-form (Controller) · shadcn (Accordion/Switch/Table) · lucide-react · bun (test runner) · GitHub Actions.

## Global Constraints

- Package manager **bun only**. Instal package baru via `bun add`. Tidak pernah npm/yarn.
- Provider Prisma **mongodb** — tidak ada migrasi; pakai `bun run db:generate` lalu `bun run db:push`.
- **Setelah setiap task, jalankan kedua gate:** `bun run lint --write` (biome) dan `bunx tsc --noEmit`. Perhatikan: `bunx tsc --noEmit` lulus bersih hanya setelah `prisma generate` (via `db:generate`) — error LSP "Cannot find module '@/lib/db'" / "implicitly has an 'any' type" adalah noise editor karena Prisma client belum di-generate di LSP, bukan error nyata.
- Test web memakai bun: `bun test features/alerts/lib/`. File test butuh `/// <reference types="bun-types" />`.
- Test agent: `bun test agent/` (21 test) — jangan sampai rusak.
- Zod **v4 top-level API** (`z.object`, `z.number().min(0).max(100)`, bukan `z.string().email()`).
- Semua tRPC procedure yang menyentuh data user adalah `protectedProcedure` dan memfilter kepemilikan `Server.userId === ctx.session.user.id` via `requireOwnedServer` (server milik orang lain → `NOT_FOUND`).
- Gaya kode: Biome 2-space, double quotes, `organizeImports: "on"`. **Dilarang menambah komentar** di kode.
- Jangan mengedit `.env` (gitignored); untuk tes lokal tambahkan `CRON_SECRET` di `.env` manual.
- `components/ui/` adalah shadcn-generated — jangan di-hand-edit.

---

### Task 1: `notified` flag di model Alert + agent

**Files:**
- Modify: `prisma/schema.prisma` (model `Alert`, baris 128-137)
- Modify: `agent/src/db.ts` (`insertAlert` baris 101-114, `resolveAlert` baris 115-122)

**Interfaces:**
- Produces: model `Alert` sekarang punya `notified Boolean @default(false)`. Agent menulis `notified: false` saat insert dan `notified: false` saat resolve.

- [ ] **Step 1: Tambah kolom `notified` di model Alert**

Ubah blok `model Alert` di `prisma/schema.prisma` menjadi:

```prisma
model Alert {
  id        String   @id @map("_id")
  serverId  String
  type      String
  value     Float
  threshold Float
  status    String   @default("triggered")
  notified  Boolean  @default(false)
  createdAt DateTime @default(now())
  @@index([serverId, createdAt])
  @@map("alert")
}
```

- [ ] **Step 2: Regenerasi Prisma client + sync DB**

```bash
bun run db:generate
bun run db:push
```

`db:push` menyentuh MongoDB Atlas yang aktif (idempotent). Jika `db:push` meminta konfirmasi drop, jawab tidak (perubahan ini tidak memerlukan drop).

- [ ] **Step 3: Update `agent/src/db.ts` — insert `notified: false`**

Ganti `insertAlert` sehingga dokumen yang diinsert menyertakan `notified: false`:

```ts
    async insertAlert(doc: {
      type: AlertType;
      value: number;
      threshold: number;
    }) {
      await col.alert().insertOne({
        serverId: config.serverId,
        type: doc.type,
        value: doc.value,
        threshold: doc.threshold,
        status: "triggered",
        notified: false,
        createdAt: new Date(),
      });
    },
```

- [ ] **Step 4: Update `agent/src/db.ts` — resolve reset `notified`**

Ganti `resolveAlert` sehingga transisi resolved ikut ter-notif oleh web job:

```ts
    async resolveAlert(type: AlertType) {
      await col
        .alert()
        .updateMany(
          { serverId: config.serverId, type, status: "triggered" },
          { $set: { status: "resolved", notified: false } },
        );
    },
```

- [ ] **Step 5: Gate**

```bash
bun run lint --write
bunx tsc --noEmit
bun test agent/
```

Expected: lint hanya 4 warning lama `noNonNullAssertion` di `scripts/deploy-agent.ts`; tsc bersih; 21 agent test pass.

- [ ] **Step 6: Commit**

```bash
git add prisma/schema.prisma agent/src/db.ts
git commit -m "feat: add notified flag to alert for web notifications"
```

---

### Task 2: `features/alerts/lib` — types, formatters, telegram, constants

**Files:**
- Create: `features/alerts/lib/types.ts`
- Create: `features/alerts/lib/constants.ts`
- Create: `features/alerts/lib/formatters.ts`
- Create: `features/alerts/lib/formatters.test.ts`
- Create: `features/alerts/lib/telegram.ts`

**Interfaces:**
- Produces (dikonsumsi Task 3, 5):
  - `export const OFFLINE_AFTER_MS = 5 * 60_000`
  - `export type AlertStatus = "triggered" | "resolved"`
  - `export type AlertKind = "cpu" | "memory" | "disk" | "offline" | "online"`
  - `export interface AlertRow { id: string; serverId: string; type: AlertKind; status: AlertStatus; value: number; threshold: number }`
  - `export interface ServerRow { id: string; name: string; status: string; lastSeenAt: Date | null }`
  - `export interface InsertAlertDoc { serverId: string; type: AlertKind; status: AlertStatus; value: number; threshold: number; notified: boolean }`
  - `export type SendMessage = (text: string) => Promise<boolean>`
  - `export function formatAlertMessage(n: { serverName: string; type: AlertKind; status: AlertStatus; value: number; threshold: number }): string`
  - `export function formatOfflineMessage(serverName: string): string`
  - `export function formatOnlineMessage(serverName: string): string`
  - `export interface DigestServer { name: string; status: ServerStatus; cpu: number | null; mem: number | null; disk: number | null; openCount: number }`
  - `export function formatDigest(servers: DigestServer[], generatedAt: Date): string`
  - `export async function sendTelegramMessage(botToken: string, chatId: string, text: string): Promise<boolean>`
  - `ServerStatus` diimpor dari `@/features/server/lib/status`.

- [ ] **Step 1: Tulis test gagal dulu**

Buat `features/alerts/lib/formatters.test.ts`:

```ts
/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test";
import {
  formatAlertMessage,
  formatDigest,
  formatOfflineMessage,
  formatOnlineMessage,
} from "./formatters";

describe("formatAlertMessage", () => {
  test("formats a triggered alert", () => {
    expect(
      formatAlertMessage({
        serverName: "vps-01",
        type: "cpu",
        status: "triggered",
        value: 95.2,
        threshold: 90,
      }),
    ).toBe("🔴 vps-01: CPU 95.2% (threshold 90%)");
  });

  test("formats a resolved alert", () => {
    expect(
      formatAlertMessage({
        serverName: "vps-01",
        type: "memory",
        status: "resolved",
        value: 10,
        threshold: 90,
      }),
    ).toBe("🟢 vps-01: Memory kembali normal");
  });
});

describe("offline/online", () => {
  test("formats offline message", () => {
    expect(formatOfflineMessage("vps-01")).toBe(
      "📡 vps-01 offline — tidak ada heartbeat.",
    );
  });
  test("formats online message", () => {
    expect(formatOnlineMessage("vps-01")).toBe("📡 vps-01 kembali online.");
  });
});

describe("formatDigest", () => {
  test("lists servers with metrics", () => {
    const text = formatDigest(
      [
        {
          name: "vps-01",
          status: "online",
          cpu: 42,
          mem: 71,
          disk: 30,
          openCount: 1,
        },
        { name: "vps-02", status: "offline", cpu: null, mem: null, disk: null, openCount: 0 },
      ],
      new Date("2026-08-10T00:00:00Z"),
    );
    expect(text).toContain("VPSentinel digest — 2026-08-10");
    expect(text).toContain("🟢 vps-01 — cpu 42% · mem 71% · disk 30% · 1 alert");
    expect(text).toContain("⚫ vps-02 — cpu — · mem — · disk —");
  });
});
```

- [ ] **Step 2: Run test untuk verifikasi gagal**

Run: `bun test features/alerts/lib/formatters.test.ts`
Expected: FAIL — `Cannot find module "./formatters"`.

- [ ] **Step 3: Buat `features/alerts/lib/types.ts`**

```ts
export type AlertStatus = "triggered" | "resolved";
export type AlertKind = "cpu" | "memory" | "disk" | "offline" | "online";

export interface AlertRow {
  id: string;
  serverId: string;
  type: AlertKind;
  status: AlertStatus;
  value: number;
  threshold: number;
}

export interface ServerRow {
  id: string;
  name: string;
  status: string;
  lastSeenAt: Date | null;
}

export interface InsertAlertDoc {
  serverId: string;
  type: AlertKind;
  status: AlertStatus;
  value: number;
  threshold: number;
  notified: boolean;
}

export type SendMessage = (text: string) => Promise<boolean>;
```

- [ ] **Step 4: Buat `features/alerts/lib/constants.ts`**

```ts
export const OFFLINE_AFTER_MS = 5 * 60_000;
```

- [ ] **Step 5: Buat `features/alerts/lib/formatters.ts`**

```ts
import type { ServerStatus } from "@/features/server/lib/status";
import type { AlertKind, AlertStatus } from "./types";

const TYPE_LABEL: Record<AlertKind, string> = {
  cpu: "CPU",
  memory: "Memory",
  disk: "Disk",
  offline: "Server",
  online: "Server",
};

export function formatAlertMessage({
  serverName,
  type,
  status,
  value,
  threshold,
}: {
  serverName: string;
  type: AlertKind;
  status: AlertStatus;
  value: number;
  threshold: number;
}): string {
  if (status === "triggered") {
    return `🔴 ${serverName}: ${TYPE_LABEL[type]} ${value.toFixed(1)}% (threshold ${threshold.toFixed(0)}%)`;
  }
  return `🟢 ${serverName}: ${TYPE_LABEL[type]} kembali normal`;
}

export function formatOfflineMessage(serverName: string): string {
  return `📡 ${serverName} offline — tidak ada heartbeat.`;
}

export function formatOnlineMessage(serverName: string): string {
  return `📡 ${serverName} kembali online.`;
}

export interface DigestServer {
  name: string;
  status: ServerStatus;
  cpu: number | null;
  mem: number | null;
  disk: number | null;
  openCount: number;
}

export function formatDigest(
  servers: DigestServer[],
  generatedAt: Date,
): string {
  const date = generatedAt.toISOString().slice(0, 10);
  if (!servers.length) {
    return `📊 VPSentinel digest — ${date}\n\nTidak ada server terdaftar.`;
  }
  const lines = servers.map((server) => {
    const icon =
      server.status === "online" ? "🟢" : server.status === "stale" ? "🟡" : "⚫";
    const cpu = server.cpu != null ? `${server.cpu.toFixed(0)}%` : "—";
    const mem = server.mem != null ? `${server.mem.toFixed(0)}%` : "—";
    const disk = server.disk != null ? `${server.disk.toFixed(0)}%` : "—";
    const alerts = server.openCount > 0 ? ` · ${server.openCount} alert` : "";
    return `${icon} ${server.name} — cpu ${cpu} · mem ${mem} · disk ${disk}${alerts}`;
  });
  return `📊 VPSentinel digest — ${date}\n\n${lines.join("\n")}`;
}
```

- [ ] **Step 6: Buat `features/alerts/lib/telegram.ts`**

```ts
export async function sendTelegramMessage(
  botToken: string,
  chatId: string,
  text: string,
): Promise<boolean> {
  try {
    const res = await fetch(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text }),
      },
    );
    return res.ok;
  } catch {
    return false;
  }
}
```

- [ ] **Step 7: Run test untuk verifikasi pass + gate**

```bash
bun test features/alerts/lib/formatters.test.ts
bun run lint --write
bunx tsc --noEmit
```

Expected: 4 formatter test pass; lint bersih (selain 4 warning lama); tsc bersih.

- [ ] **Step 8: Commit**

```bash
git add features/alerts/lib
git commit -m "feat(alerts): add telegram formatters and message sender"
```

---

### Task 3: `run-jobs` — deteksi offline + notifikasi alert + digest

**Files:**
- Create: `features/alerts/lib/run-jobs.ts`
- Create: `features/alerts/lib/run-jobs.test.ts`

**Interfaces:**
- Consumes: `OFLINE_AFTER_MS`, `AlertRow`, `ServerRow`, `InsertAlertDoc`, `SendMessage` dari `./types` dan `./constants`; `formatAlertMessage`, `formatOfflineMessage`, `formatOnlineMessage`, `formatDigest` dari `./formatters`.
- Produces (dikonsumsi Task 5):
  - `export interface Transition { serverId: string; serverName: string; type: "offline" | "online" }`
  - `export function computeTransitions(servers: ServerRow[], now: Date): Transition[]`
  - `export interface AlertsJobDb { listServers(): Promise<ServerRow[]>; setStatus(serverId: string, status: "active" | "offline"): Promise<void>; insertAlert(doc: InsertAlertDoc): Promise<void>; listUnnotifiedAlerts(): Promise<AlertRow[]>; markNotified(alertIds: string[]): Promise<void> }`
  - `export interface AlertsJobResult { notificationsSent: number; offlineTransitions: number }`
  - `export async function runAlertsJob(db: AlertsJobDb, send: SendMessage, now: Date): Promise<AlertsJobResult>`
  - `export interface DigestJobDb { listDigestServers(): Promise<DigestServer[]> }`
  - `export interface DigestJobResult { digestSent: boolean }`
  - `export async function runDigestJob(db: DigestJobDb, send: SendMessage, now: Date): Promise<DigestJobResult>`

- [ ] **Step 1: Tulis test gagal dulu**

Buat `features/alerts/lib/run-jobs.test.ts`:

```ts
/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test";
import {
  type AlertsJobDb,
  computeTransitions,
  runAlertsJob,
} from "./run-jobs";
import type { AlertRow, ServerRow } from "./types";

function makeServer(over: Partial<ServerRow>): ServerRow {
  return {
    id: "srv_1",
    name: "vps-01",
    status: "active",
    lastSeenAt: new Date(),
    ...over,
  };
}

function makeDb(): {
  db: AlertsJobDb;
  alerts: AlertRow[];
  notified: string[];
  statuses: Record<string, string>;
} {
  const alerts: AlertRow[] = [];
  const notified: string[] = [];
  const statuses: Record<string, string> = {};
  return {
    alerts,
    notified,
    statuses,
    db: {
      listServers: async () => [],
      setStatus: async (serverId, status) => {
        statuses[serverId] = status;
      },
      insertAlert: async (doc) => {
        alerts.push({ id: `a${alerts.length + 1}`, ...doc });
      },
      listUnnotifiedAlerts: async () => alerts.filter((a) => !notified.includes(a.id)),
      markNotified: async (ids) => notified.push(...ids),
    },
  };
}

describe("computeTransitions", () => {
  const now = new Date("2026-08-10T00:10:00Z");

  test("flags a server with stale lastSeenAt as offline", () => {
    const servers = [
      makeServer({
        status: "active",
        lastSeenAt: new Date("2026-08-10T00:00:00Z"),
      }),
    ];
    expect(computeTransitions(servers, now)).toEqual([
      { serverId: "srv_1", serverName: "vps-01", type: "offline" },
    ]);
  });

  test("flags an offline server back to online when heartbeat resumes", () => {
    const servers = [
      makeServer({
        status: "offline",
        lastSeenAt: new Date("2026-08-10T00:09:00Z"),
      }),
    ];
    expect(computeTransitions(servers, now)).toEqual([
      { serverId: "srv_1", serverName: "vps-01", type: "online" },
    ]);
  });

  test("no transition when already offline with stale heartbeat", () => {
    const servers = [
      makeServer({
        status: "offline",
        lastSeenAt: new Date("2026-08-10T00:00:00Z"),
      }),
    ];
    expect(computeTransitions(servers, now)).toEqual([]);
  });

  test("no transition when missing lastSeenAt but status already offline", () => {
    const servers = [makeServer({ status: "offline", lastSeenAt: null })];
    expect(computeTransitions(servers, now)).toEqual([]);
  });
});

describe("runAlertsJob", () => {
  const now = new Date("2026-08-10T00:10:00Z");

  test("sends offline notification once and marks alert notified", async () => {
    const { db, alerts, notified, statuses } = makeDb();
    db.listServers = async () => [
      makeServer({
        status: "active",
        lastSeenAt: new Date("2026-08-10T00:00:00Z"),
      }),
    ];
    const sent: string[] = [];
    const result = await runAlertsJob(db, async (text) => {
      sent.push(text);
      return true;
    }, now);

    expect(result.offlineTransitions).toBe(1);
    expect(statuses["srv_1"]).toBe("offline");
    expect(sent).toEqual(["📡 vps-01 offline — tidak ada heartbeat."]);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].type).toBe("offline");
    expect(alerts[0].notified).toBe(true);

    const result2 = await runAlertsJob(db, async (text) => {
      sent.push(text);
      return true;
    }, now);
    expect(result2.offlineTransitions).toBe(0);
    expect(sent).toHaveLength(1);
  });

  test("sends and marks threshold alerts, including resolved", async () => {
    const { db, notified, alerts } = makeDb();
    db.listServers = async () => [makeServer({})];
    db.listUnnotifiedAlerts = async () => [
      { id: "a1", serverId: "srv_1", type: "cpu", status: "triggered", value: 95, threshold: 90 },
      { id: "a2", serverId: "srv_1", type: "memory", status: "resolved", value: 0, threshold: 90 },
    ];
    const sent: string[] = [];
    const result = await runAlertsJob(db, async (text) => {
      sent.push(text);
      return true;
    }, now);

    expect(result.notificationsSent).toBe(2);
    expect(notified).toEqual(["a1", "a2"]);
    expect(sent).toEqual([
      "🔴 vps-01: CPU 95.0% (threshold 90%)",
      "🟢 vps-01: Memory kembali normal",
    ]);
    expect(alerts).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run test untuk verifikasi gagal**

Run: `bun test features/alerts/lib/run-jobs.test.ts`
Expected: FAIL — `Cannot find module "./run-jobs"`.

- [ ] **Step 3: Implementasi `run-jobs.ts`**

```ts
import { OFFLINE_AFTER_MS } from "./constants";
import {
  formatAlertMessage,
  formatDigest,
  formatOfflineMessage,
  formatOnlineMessage,
  type DigestServer,
} from "./formatters";
import type { AlertRow, InsertAlertDoc, SendMessage, ServerRow } from "./types";

export interface Transition {
  serverId: string;
  serverName: string;
  type: "offline" | "online";
}

export function computeTransitions(
  servers: ServerRow[],
  now: Date,
): Transition[] {
  const transitions: Transition[] = [];
  for (const server of servers) {
    const elapsedMs = server.lastSeenAt
      ? now.getTime() - server.lastSeenAt.getTime()
      : Number.POSITIVE_INFINITY;
    if (elapsedMs > OFFLINE_AFTER_MS && server.status !== "offline") {
      transitions.push({
        serverId: server.id,
        serverName: server.name,
        type: "offline",
      });
    } else if (elapsedMs <= OFFLINE_AFTER_MS && server.status === "offline") {
      transitions.push({
        serverId: server.id,
        serverName: server.name,
        type: "online",
      });
    }
  }
  return transitions;
}

export interface AlertsJobDb {
  listServers(): Promise<ServerRow[]>;
  setStatus(serverId: string, status: "active" | "offline"): Promise<void>;
  insertAlert(doc: InsertAlertDoc): Promise<void>;
  listUnnotifiedAlerts(): Promise<AlertRow[]>;
  markNotified(alertIds: string[]): Promise<void>;
}

export interface AlertsJobResult {
  notificationsSent: number;
  offlineTransitions: number;
}

export async function runAlertsJob(
  db: AlertsJobDb,
  send: SendMessage,
  now: Date,
): Promise<AlertsJobResult> {
  const servers = await db.listServers();
  const transitions = computeTransitions(servers, now);
  for (const transition of transitions) {
    await db.setStatus(
      transition.serverId,
      transition.type === "offline" ? "offline" : "active",
    );
    await db.insertAlert({
      serverId: transition.serverId,
      type: transition.type,
      status: transition.type === "offline" ? "triggered" : "resolved",
      value: 0,
      threshold: 0,
      notified: true,
    });
    await send(
      transition.type === "offline"
        ? formatOfflineMessage(transition.serverName)
        : formatOnlineMessage(transition.serverName),
    );
  }

  const serverNameById = new Map(servers.map((server) => [server.id, server.name]));
  const alerts = await db.listUnnotifiedAlerts();
  let notificationsSent = 0;
  for (const alert of alerts) {
    const ok = await send(
      formatAlertMessage({
        serverName: serverNameById.get(alert.serverId) ?? alert.serverId,
        type: alert.type,
        status: alert.status,
        value: alert.value,
        threshold: alert.threshold,
      }),
    );
    if (ok) notificationsSent += 1;
  }
  if (alerts.length) {
    await db.markNotified(alerts.map((alert) => alert.id));
  }
  return { notificationsSent, offlineTransitions: transitions.length };
}

export interface DigestJobDb {
  listDigestServers(): Promise<DigestServer[]>;
}

export interface DigestJobResult {
  digestSent: boolean;
}

export async function runDigestJob(
  db: DigestJobDb,
  send: SendMessage,
  now: Date,
): Promise<DigestJobResult> {
  const servers = await db.listDigestServers();
  const ok = await send(formatDigest(servers, now));
  return { digestSent: ok };
}
```

- [ ] **Step 4: Run test untuk verifikasi pass + gate**

```bash
bun test features/alerts/lib/run-jobs.test.ts
bun test features/alerts/lib/formatters.test.ts
bun run lint --write
bunx tsc --noEmit
```

Expected: 8 test pass (4 formatter + 4 run-jobs); lint bersih (selain 4 warning lama); tsc bersih.

- [ ] **Step 5: Commit**

```bash
git add features/alerts/lib/run-jobs.ts features/alerts/lib/run-jobs.test.ts
git commit -m "feat(alerts): add offline detection and notification jobs"
```

---

### Task 4: tRPC router `alerts`

**Files:**
- Create: `server/trpc/routers/alerts-router.ts`
- Modify: `server/trpc/routers/_app.ts`

**Interfaces:**
- Consumes: `requireOwnedServer` dari `./ownership`; `serverStatus` dari `@/features/server/lib/status`.
- Produces (dikonsumsi Task 6):
  - `alerts.list` → `{ id: string; name: string; status: ServerStatus; openCount: number; alertConfig: AlertConfig | null }[]`
  - `alerts.updateConfig` input `{ serverId, thresholdCpu?, thresholdMem?, thresholdDisk?, enabled? }` → `AlertConfig`
  - `alerts.history` input `{ serverId, limit? }` → `Alert[]`
  - `alerts.open` → `{ id, serverId, serverName, type, value, threshold, createdAt }[]`

- [ ] **Step 1: Buat `server/trpc/routers/alerts-router.ts`**

```ts
import { z } from "zod";
import { serverStatus } from "@/features/server/lib/status";
import { createTRPCRouter, protectedProcedure } from "@/server/trpc/trpc";
import { requireOwnedServer } from "./ownership";

export const alertsRouter = createTRPCRouter({
  list: protectedProcedure.query(async ({ ctx }) => {
    const servers = await ctx.prisma.server.findMany({
      where: { userId: ctx.session.user.id },
      orderBy: { createdAt: "asc" },
    });
    const serverIds = servers.map((server) => server.id);
    const [configs, openAlerts] = await Promise.all([
      serverIds.length
        ? ctx.prisma.alertConfig.findMany({
            where: { serverId: { in: serverIds } },
          })
        : Promise.resolve([]),
      serverIds.length
        ? ctx.prisma.alert.findMany({
            where: { serverId: { in: serverIds }, status: "triggered" },
          })
        : Promise.resolve([]),
    ]);
    const configByServer = new Map(
      configs.map((config) => [config.serverId, config]),
    );
    const openByServer = new Map<string, number>();
    for (const alert of openAlerts) {
      openByServer.set(
        alert.serverId,
        (openByServer.get(alert.serverId) ?? 0) + 1,
      );
    }
    return servers.map((server) => ({
      id: server.id,
      name: server.name,
      status: serverStatus(server.lastSeenAt),
      openCount: openByServer.get(server.id) ?? 0,
      alertConfig: configByServer.get(server.id) ?? null,
    }));
  }),

  updateConfig: protectedProcedure
    .input(
      z.object({
        serverId: z.string().min(1),
        thresholdCpu: z.number().min(0).max(100).optional(),
        thresholdMem: z.number().min(0).max(100).optional(),
        thresholdDisk: z.number().min(0).max(100).optional(),
        enabled: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const server = await requireOwnedServer(ctx, input.serverId);
      return ctx.prisma.alertConfig.upsert({
        where: { serverId: server.id },
        create: {
          serverId: server.id,
          thresholdCpu: input.thresholdCpu ?? 90,
          thresholdMem: input.thresholdMem ?? 90,
          thresholdDisk: input.thresholdDisk ?? 90,
          enabled: input.enabled ?? true,
        },
        update: {
          ...(input.thresholdCpu != null ? { thresholdCpu: input.thresholdCpu } : {}),
          ...(input.thresholdMem != null ? { thresholdMem: input.thresholdMem } : {}),
          ...(input.thresholdDisk != null ? { thresholdDisk: input.thresholdDisk } : {}),
          ...(input.enabled != null ? { enabled: input.enabled } : {}),
        },
      });
    }),

  history: protectedProcedure
    .input(
      z.object({
        serverId: z.string().min(1),
        limit: z.number().int().min(1).max(200).default(50),
      }),
    )
    .query(async ({ ctx, input }) => {
      const server = await requireOwnedServer(ctx, input.serverId);
      return ctx.prisma.alert.findMany({
        where: { serverId: server.id },
        orderBy: { createdAt: "desc" },
        take: input.limit,
      });
    }),

  open: protectedProcedure.query(async ({ ctx }) => {
    const servers = await ctx.prisma.server.findMany({
      where: { userId: ctx.session.user.id },
    });
    const alerts = await ctx.prisma.alert.findMany({
      where: { serverId: { in: servers.map((server) => server.id) }, status: "triggered" },
      orderBy: { createdAt: "desc" },
    });
    const nameById = new Map(servers.map((server) => [server.id, server.name]));
    return alerts.map((alert) => ({
      id: alert.id,
      serverId: alert.serverId,
      serverName: nameById.get(alert.serverId) ?? alert.serverId,
      type: alert.type,
      value: alert.value,
      threshold: alert.threshold,
      createdAt: alert.createdAt,
    }));
  }),
});
```

- [ ] **Step 2: Registrasi di `_app.ts`**

Ubah `server/trpc/routers/_app.ts` — tambahkan import dan daftarkan router:

```ts
import { alertsRouter } from "@/server/trpc/routers/alerts-router";
import { authRouter } from "@/server/trpc/routers/auth-router";
import { metricsRouter } from "@/server/trpc/routers/metrics-router";
import { serverRouter } from "@/server/trpc/routers/server-router";
```

dan di objek `appRouter`:

```ts
  account: authRouter,
  server: serverRouter,
  metrics: metricsRouter,
  alerts: alertsRouter,
});
```

- [ ] **Step 3: Gate**

```bash
bun run lint --write
bunx tsc --noEmit
```

Expected: lint bersih (selain 4 warning lama); tsc bersih. (Tidak ada test web untuk router; validasi tipe cukup.)

- [ ] **Step 4: Commit**

```bash
git add server/trpc/routers/alerts-router.ts server/trpc/routers/_app.ts
git commit -m "feat(alerts): add tRPC alerts router"
```

---

### Task 5: Adapter Prisma + route handler `/api/cron`

**Files:**
- Create: `features/alerts/lib/prisma-jobs.ts`
- Create: `app/api/cron/route.ts`

**Interfaces:**
- Consumes: `AlertsJobDb`, `DigestJobDb`, `runAlertsJob`, `runDigestJob` dari Task 3; `sendTelegramMessage` dari Task 2; `prisma` dari `@/lib/db`; `serverStatus` + `parseMetric` dari `@/features/server/lib/status` dan `@/features/server/lib/metrics`.
- Produces: endpoint `POST /api/cron?job=alerts|digest` yang dipanggil GitHub Actions.

- [ ] **Step 1: Buat `features/alerts/lib/prisma-jobs.ts`**

```ts
import type { PrismaClient } from "@prisma/client";
import { parseMetric } from "@/features/server/lib/metrics";
import { serverStatus } from "@/features/server/lib/status";
import type {
  AlertsJobDb,
  DigestJobDb,
} from "@/features/alerts/lib/run-jobs";
import type { AlertKind } from "@/features/alerts/lib/types";

export function prismaAlertsDb(prisma: PrismaClient): AlertsJobDb {
  return {
    async listServers() {
      const servers = await prisma.server.findMany();
      return servers.map((server) => ({
        id: server.id,
        name: server.name,
        status: server.status,
        lastSeenAt: server.lastSeenAt,
      }));
    },
    async setStatus(serverId, status) {
      await prisma.server.update({
        where: { id: serverId },
        data: { status },
      });
    },
    async insertAlert(doc) {
      await prisma.alert.create({ data: doc });
    },
    async listUnnotifiedAlerts() {
      const alerts = await prisma.alert.findMany({
        where: { notified: { not: true } },
      });
      return alerts.map((alert) => ({
        id: alert.id,
        serverId: alert.serverId,
        type: alert.type as AlertKind,
        status: alert.status as "triggered" | "resolved",
        value: alert.value,
        threshold: alert.threshold,
      }));
    },
    async markNotified(alertIds) {
      await prisma.alert.updateMany({
        where: { id: { in: alertIds } },
        data: { notified: true },
      });
    },
  };
}

export function prismaDigestDb(prisma: PrismaClient): DigestJobDb {
  return {
    async listDigestServers() {
      const servers = await prisma.server.findMany();
      const [latestMetrics, openAlerts] = await Promise.all([
        servers.length
          ? prisma.metric.findMany({
              where: { serverId: { in: servers.map((server) => server.id) } },
              orderBy: { ts: "desc" },
              distinct: ["serverId"],
            })
          : Promise.resolve([]),
        servers.length
          ? prisma.alert.findMany({
              where: { status: "triggered" },
            })
          : Promise.resolve([]),
      ]);
      const metricByServer = new Map(
        latestMetrics.map((metric) => [metric.serverId, parseMetric(metric.payload)]),
      );
      const openByServer = new Map<string, number>();
      for (const alert of openAlerts) {
        openByServer.set(alert.serverId, (openByServer.get(alert.serverId) ?? 0) + 1);
      }
      return servers.map((server) => {
        const latest = metricByServer.get(server.id);
        return {
          name: server.name,
          status: serverStatus(server.lastSeenAt),
          cpu: latest?.cpuUsage ?? null,
          mem: latest?.memUsedPercent ?? null,
          disk: latest?.diskMax ?? null,
          openCount: openByServer.get(server.id) ?? 0,
        };
      });
    },
  };
}
```

- [ ] **Step 2: Buat `app/api/cron/route.ts`**

```ts
import { NextResponse } from "next/server";
import {
  prismaAlertsDb,
  prismaDigestDb,
} from "@/features/alerts/lib/prisma-jobs";
import {
  runAlertsJob,
  runDigestJob,
} from "@/features/alerts/lib/run-jobs";
import { sendTelegramMessage } from "@/features/alerts/lib/telegram";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (request.headers.get("x-cron-secret") !== process.env.CRON_SECRET) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const botToken = process.env.TELEGRAM_BOT_TOKEN ?? "";
  const chatId = process.env.TELEGRAM_CHAT_ID ?? "";
  if (!botToken || !chatId) {
    return NextResponse.json(
      { ok: false, error: "TELEGRAM_* env missing" },
      { status: 500 },
    );
  }
  const send = (text: string) => sendTelegramMessage(botToken, chatId, text);
  const job = new URL(request.url).searchParams.get("job");
  try {
    if (job === "digest") {
      const result = await runDigestJob(
        prismaDigestDb(prisma),
        send,
        new Date(),
      );
      return NextResponse.json({ ok: true, ...result });
    }
    const result = await runAlertsJob(prismaAlertsDb(prisma), send, new Date());
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("[cron]", error);
    return NextResponse.json({ ok: false, error: String(error) }, { status: 500 });
  }
}
```

- [ ] **Step 3: Gate + build**

```bash
bun run lint --write
bunx tsc --noEmit
bun run build
```

Expected: lint bersih (selain 4 warning lama); tsc bersih; `next build` sukses dengan route `/api/cron` terdaftar.

- [ ] **Step 4: Commit**

```bash
git add features/alerts/lib/prisma-jobs.ts app/api/cron/route.ts
git commit -m "feat(alerts): add cron route handler for alerts and digest jobs"
```

---

### Task 6: Halaman `/alerts` + menu sidebar

**Files:**
- Create: `app/alerts/layout.tsx`
- Create: `app/alerts/page.tsx`
- Create: `features/alerts/components/alerts-page-client.tsx`
- Create: `features/alerts/components/server-alert-item.tsx`
- Create: `features/alerts/components/alert-history.tsx`
- Create: `features/alerts/components/open-alerts-banner.tsx`
- Modify: `features/server/components/dashboard-shell.tsx` (tambah menu "Alerts" di bawah "Overview")

**Interfaces:**
- Consumes: `alerts.list`, `alerts.open`, `alerts.history`, `alerts.updateConfig` dari Task 4; `getServerTrpc` dari `@/server/trpc/server`; `DashboardShell` dari `@/features/server/components/dashboard-shell`; `StatusBadge` dari `@/features/server/components/status-badge`; komponen shadcn `Accordion*`, `Switch`, `Table*`, `Button`, `Input`, `Label`.

- [ ] **Step 1: Buat `app/alerts/layout.tsx`**

```tsx
import { redirect } from "next/navigation";
import { DashboardShell } from "@/features/server/components/dashboard-shell";
import { getServerTrpc } from "@/server/trpc/server";

export default async function AlertsLayout({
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

- [ ] **Step 2: Buat `app/alerts/page.tsx`**

```tsx
import { AlertsPageClient } from "@/features/alerts/components/alerts-page-client";
import { getServerTrpc } from "@/server/trpc/server";

export default async function AlertsPage() {
  const trpc = await getServerTrpc();
  const [servers, openAlerts] = await Promise.all([
    trpc.alerts.list(),
    trpc.alerts.open(),
  ]);
  return (
    <AlertsPageClient initialServers={servers} initialOpenAlerts={openAlerts} />
  );
}
```

- [ ] **Step 3: Buat `features/alerts/components/alerts-page-client.tsx`**

```tsx
"use client";

import { BellRing } from "lucide-react";
import { Accordion } from "@/components/ui/accordion";
import { OpenAlertsBanner } from "@/features/alerts/components/open-alerts-banner";
import { ServerAlertItem } from "@/features/alerts/components/server-alert-item";
import { type RouterOutputs, trpc } from "@/lib/trpc/client";

type ServerAlertView = RouterOutputs["alerts"]["list"][number];
type OpenAlert = RouterOutputs["alerts"]["open"][number];

export function AlertsPageClient({
  initialServers,
  initialOpenAlerts,
}: {
  initialServers: ServerAlertView[];
  initialOpenAlerts: OpenAlert[];
}) {
  const serversQuery = trpc.alerts.list.useQuery(undefined, {
    initialData: initialServers,
    refetchInterval: 15_000,
  });
  const openQuery = trpc.alerts.open.useQuery(undefined, {
    initialData: initialOpenAlerts,
    refetchInterval: 15_000,
  });
  const openAlerts = openQuery.data ?? [];

  return (
    <div className="space-y-8">
      <div className="flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
          <BellRing className="size-5" />
        </span>
        <div>
          <h1 className="text-3xl font-semibold tracking-[-0.05em] md:text-4xl">
            Alerts
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Threshold dievaluasi agent setiap 15 detik; notifikasi Telegram otomatis.
          </p>
        </div>
      </div>
      <OpenAlertsBanner openAlerts={openAlerts} />
      <Accordion type="single" collapsible>
        {(serversQuery.data ?? []).map((server) => (
          <ServerAlertItem key={server.id} server={server} />
        ))}
      </Accordion>
    </div>
  );
}
```

- [ ] **Step 4: Buat `features/alerts/components/server-alert-item.tsx`**

```tsx
"use client";

import { useTransition } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import {
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { AlertHistory } from "@/features/alerts/components/alert-history";
import { StatusBadge } from "@/features/server/components/status-badge";
import { type RouterOutputs, trpc } from "@/lib/trpc/client";

type ServerAlertView = RouterOutputs["alerts"]["list"][number];

type ThresholdForm = {
  thresholdCpu: number;
  thresholdMem: number;
  thresholdDisk: number;
  enabled: boolean;
};

function ThresholdField({
  control,
  name,
  label,
}: {
  control: ReturnType<typeof useForm<ThresholdForm>>["control"];
  name: "thresholdCpu" | "thresholdMem" | "thresholdDisk";
  label: string;
}) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={name}>{label}</Label>
          <Input
            id={name}
            type="number"
            min={0}
            max={100}
            value={field.value}
            onChange={(event) => field.onChange(Number(event.target.value))}
          />
        </div>
      )}
    />
  );
}

export function ServerAlertItem({ server }: { server: ServerAlertView }) {
  const updateConfig = trpc.alerts.updateConfig.useMutation();
  const [isPending, startTransition] = useTransition();
  const { control, handleSubmit } = useForm<ThresholdForm>({
    defaultValues: {
      thresholdCpu: server.alertConfig?.thresholdCpu ?? 90,
      thresholdMem: server.alertConfig?.thresholdMem ?? 90,
      thresholdDisk: server.alertConfig?.thresholdDisk ?? 90,
      enabled: server.alertConfig?.enabled ?? true,
    },
  });

  const onSubmit = handleSubmit((values) => {
    startTransition(async () => {
      await updateConfig.mutateAsync({ serverId: server.id, ...values });
      toast.success(`${server.name}: threshold disimpan.`);
    });
  });

  return (
    <AccordionItem value={server.id}>
      <AccordionTrigger className="px-2">
        <span className="flex items-center gap-3">
          <span className="font-medium">{server.name}</span>
          <StatusBadge status={server.status} />
        </span>
      </AccordionTrigger>
      <AccordionContent>
        <div className="flex flex-col gap-5">
          <form
            onSubmit={onSubmit}
            className="flex flex-col gap-4 rounded-xl border border-border/70 bg-card/50 p-4"
          >
            <div className="grid gap-4 sm:grid-cols-3">
              <ThresholdField control={control} name="thresholdCpu" label="CPU (%)" />
              <ThresholdField control={control} name="thresholdMem" label="Memory (%)" />
              <ThresholdField control={control} name="thresholdDisk" label="Disk (%)" />
            </div>
            <div className="flex items-center justify-between gap-3">
              <Controller
                control={control}
                name="enabled"
                render={({ field }) => (
                  <label className="flex items-center gap-2 text-sm">
                    <Switch
                      checked={field.value}
                      onCheckedChange={field.onChange}
                    />
                    Alerting aktif
                  </label>
                )}
              />
              <Button type="submit" size="sm" disabled={isPending}>
                {isPending ? "Menyimpan…" : "Simpan"}
              </Button>
            </div>
          </form>
          <AlertHistory serverId={server.id} />
        </div>
      </AccordionContent>
    </AccordionItem>
  );
}
```

- [ ] **Step 5: Buat `features/alerts/components/alert-history.tsx`**

```tsx
"use client";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { trpc } from "@/lib/trpc/client";

export function AlertHistory({ serverId }: { serverId: string }) {
  const historyQuery = trpc.alerts.history.useQuery(
    { serverId, limit: 50 },
    { refetchInterval: 15_000 },
  );
  const alerts = historyQuery.data ?? [];
  if (!alerts.length) {
    return <p className="text-sm text-muted-foreground">Belum ada alert.</p>;
  }
  return (
    <div className="overflow-hidden rounded-xl border border-border/70">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Status</TableHead>
            <TableHead>Type</TableHead>
            <TableHead className="text-right">Value / threshold</TableHead>
            <TableHead className="text-right">Waktu</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {alerts.map((alert) => (
            <TableRow key={alert.id}>
              <TableCell>
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 text-xs font-medium",
                    alert.status === "triggered"
                      ? "text-red-600 dark:text-red-400"
                      : "text-emerald-700 dark:text-emerald-300",
                  )}
                >
                  <span className="size-1.5 rounded-full bg-current" />
                  {alert.status}
                </span>
              </TableCell>
              <TableCell className="font-mono text-xs">{alert.type}</TableCell>
              <TableCell className="text-right font-mono text-xs">
                {alert.status === "triggered"
                  ? `${alert.value.toFixed(1)}% / ${alert.threshold.toFixed(0)}%`
                  : "—"}
              </TableCell>
              <TableCell className="text-right text-xs text-muted-foreground">
                {new Date(alert.createdAt).toLocaleString()}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
```

- [ ] **Step 6: Buat `features/alerts/components/open-alerts-banner.tsx`**

```tsx
"use client";

import { AlertTriangle, CheckCircle2 } from "lucide-react";
import type { RouterOutputs } from "@/lib/trpc/client";

type OpenAlert = RouterOutputs["alerts"]["open"][number];

export function OpenAlertsBanner({ openAlerts }: { openAlerts: OpenAlert[] }) {
  if (!openAlerts.length) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
        <CheckCircle2 className="size-4 shrink-0" />
        Semua server dalam kondisi normal.
      </div>
    );
  }
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <div className="flex flex-col gap-1">
        <span className="font-medium">
          {openAlerts.length} alert aktif
        </span>
        <ul className="list-disc pl-4">
          {openAlerts.slice(0, 5).map((alert) => (
            <li key={alert.id}>
              {alert.serverName} · {alert.type} ·{" "}
              {alert.value.toFixed(1)}% (threshold {alert.threshold.toFixed(0)}%)
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
```

- [ ] **Step 7: Tambah menu "Alerts" di sidebar**

Ubah `features/server/components/dashboard-shell.tsx`:
- Tambah `BellRing` ke import lucide-react (baris 3).
- Tambah item menu tepat setelah `</SidebarMenuItem>` "Overview" (baris 89), di dalam `SidebarMenu` yang sama:

```tsx
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                isActive={pathname === "/alerts"}
                className="h-10 rounded-xl"
              >
                <Link href="/alerts">
                  <BellRing />
                  <span>Alerts</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
```

- [ ] **Step 8: Gate + build**

```bash
bun run lint --write
bunx tsc --noEmit
bun run build
```

Expected: lint bersih (selain 4 warning lama); tsc bersih; build sukses dengan route `/alerts` terdaftar.

- [ ] **Step 9: Commit**

```bash
git add app/alerts features/alerts/components features/server/components/dashboard-shell.tsx
git commit -m "feat(alerts): add alerts page with collapsible threshold config"
```

---

### Task 7: GitHub Actions workflows + README

**Files:**
- Create: `.github/workflows/telemetry-alerts.yml`
- Create: `.github/workflows/telemetry-digest.yml`
- Modify: `README.md` (tabel env baris 54-61, roadmap baris 107-115)

**Interfaces:**
- Consumes: endpoint `POST /api/cron` dari Task 5. Membutuhkan GitHub secrets `APP_URL` dan `CRON_SECRET` (dokumentasikan di README, tidak perlu dikonfigurasi oleh implementer).

- [ ] **Step 1: Buat `.github/workflows/telemetry-alerts.yml`**

```yaml
name: Telemetry alerts

on:
  schedule:
    - cron: "*/5 * * * *"
  workflow_dispatch:

jobs:
  alerts:
    runs-on: ubuntu-latest
    steps:
      - name: Trigger alerts job
        run: >
          curl -sSf -X POST
          "${{ secrets.APP_URL }}/api/cron?job=alerts"
          -H "x-cron-secret: ${{ secrets.CRON_SECRET }}"
```

- [ ] **Step 2: Buat `.github/workflows/telemetry-digest.yml`**

```yaml
name: Telemetry digest

on:
  schedule:
    - cron: "0 7 * * *"
  workflow_dispatch:

jobs:
  digest:
    runs-on: ubuntu-latest
    steps:
      - name: Trigger digest job
        run: >
          curl -sSf -X POST
          "${{ secrets.APP_URL }}/api/cron?job=digest"
          -H "x-cron-secret: ${{ secrets.CRON_SECRET }}"
```

- [ ] **Step 3: Update README env table**

Di tabel env (baris 54-61), ganti baris `TELEGRAM_*` dan tambah dua baris:

```markdown
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | notifikasi & digest Telegram |
| `CRON_SECRET` | proteksi route `/api/cron` yang dipanggil GitHub Actions |
```

Di bawah tabel env, tambahkan paragraf GitHub Actions:

```markdown
### Scheduled jobs (GitHub Actions)

Workflow `.github/workflows/telemetry-alerts.yml` (tiap 5 menit) dan
`telemetry-digest.yml` (harian 07:00 UTC) memanggil `POST /api/cron` di URL deploy.
Tambahkan dua secrets di repo GitHub:

- `APP_URL` — URL web app yang sudah di-deploy (mis. `https://xxx.vercel.app`)
- `CRON_SECRET` — nilai yang sama dengan `CRON_SECRET` di env web app
```

- [ ] **Step 4: Update README roadmap**

Ganti blok roadmap (baris 112-115) menjadi:

```markdown
- [x] Dashboard web (kueri `metric`/`metric_rollup` via tRPC, chart)
- [x] Halaman manajemen server & konfigurasi alert
- [x] Notifikasi (Telegram) — alert threshold, offline/online, digest harian
- [ ] Hardening: restricted MongoDB user untuk agent
```

- [ ] **Step 5: Gate**

```bash
bun run lint --write
```

Expected: lint bersih (selain 4 warning lama). YAML tidak di-lint biome; verifikasi struktur manual.

- [ ] **Step 6: Commit**

```bash
git add .github/workflows README.md
git commit -m "chore: add scheduled telemetry workflows and docs"
```

---

## Self-Review

**Spec coverage:**
- Halaman `/alerts` Accordion collapsible + form threshold + riwayat → Task 6.
- Router `alerts` (list/updateConfig/history/open) + register → Task 4.
- Telegram web-side, `notified` flag, formatter, kirim sekali → Task 1, 2, 3.
- Deteksi offline tulis `Server.status` + insert Alert offline/online `notified: true` → Task 3.
- Job `alerts` tiap 5 menit + `digest` harian 07:00 UTC via GitHub Actions → Task 5, 7.
- Prisma `Alert.notified` + agent `insertAlert`/`resolveAlert` → Task 1.
- Test formatter + deteksi offline → Task 2, 3.

**Placeholder scan:** semua langkah berisi kode lengkap; tidak ada TBD/TODO.

**Type consistency:** `AlertRow`/`ServerRow`/`InsertAlertDoc`/`SendMessage` didefinisikan Task 2 dan dipakai Task 3 & 5 dengan nama sama; `formatAlertMessage`/`formatOfflineMessage`/`formatOnlineMessage`/`formatDigest` konsisten; `alerts.list`/`open`/`history`/`updateConfig` dipakai Task 6 sesuai definisi Task 4. `OFFLINE_AFTER_MS = 5 * 60_000` konsisten dengan `STALE_WINDOW_MS` di `features/server/lib/status.ts`.
