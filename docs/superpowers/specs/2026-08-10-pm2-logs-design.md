# Design: PM2 Logs & Process Status

> **Versi:** 1.0 · **Status:** Approved · **Tanggal:** 2026-08-10

---

## 1. Overview

Iterasi berikutnya dari dashboard monitoring VPSentinel: menampilkan **status proses PM2**
(setara `pm2 list`) dan **log aplikasi PM2 stdout/stderr** (setara `pm2 logs`) untuk tiap
server di web app. Agent di VPS sudah menjalankan systemd daemon; fitur ini menambah modul
baru di agent yang mem-poll PM2 dan menulis status/log ke MongoDB Atlas, lalu web app membacanya
via tRPC + Prisma.

Pola utama mengikuti arsitektur yang ada: **agent menulis langsung ke MongoDB** (bukan lewat
API), retensi diatur TTL, modul agent unit-testable via interface `MetricDb`.

## 2. Goals

- Agent menampilkan **status tiap app PM2** (name, pm_id, pid, status, restarts, uptime,
  CPU %, mem) — di-upsert per `[serverId, app]`.
- Agent men-**tail file log** `pm_out_log_path`/`pm_err_log_path` dengan **offset tracking di DB**
  (anti-duplikat setelah restart agent, tahan logrotate/truncate).
- Baris log disimpan per dokumen di koleksi `pm2_log` dengan **TTL 7 hari**.
- Halaman baru `/dashboard/[serverId]/logs` dengan **tabs "Processes" | "Logs"**,
  filter app + stream, auto-refresh, pagination "load older".
- Degradasi graceful jika PM2 tidak terdeteksi di VPS (dashboard tampil kosong, agent tetap jalan).
- Test (bun) untuk modul pm2 agent: parsing jlist, tailing, logrotate, truncate, batas batch.

## 3. Non-Goals

- Streaming log real-time kontinu (pilih **refresh berkala**: proses 30s, log 5s).
- Menjalankan command PM2 lain dari web (start/stop/restart) — read-only.
- Konfigurasi `log_date_format` PM2 untuk mendapatkan timestamp log yang sebenarnya
  (tetap memakai waktu baca agent — lihat §5 limitasi).
- Multiple PM2 daemon (per-user) di satu VPS — cukup satu `PM2_HOME`/user yang diakses agent.
- Rotasi log via `pm2-logrotate` — cukup tahan inode berubah, tidak memicunya.
- Riwayat status proses (snapshot historis) — cukup status terkini per app.

## 4. Data model

Tiga model baru di `prisma/schema.prisma` (semua `String @id @map("_id")`, `serverId` polos
tanpa relasi Prisma — konsisten dengan model monitoring yang ada).

### `Pm2Process` → koleksi `pm2_process`

Status terkini tiap app. Di-upsert oleh agent, **satu dokumen per `[serverId, app]`**. Tidak
perlu TTL karena hanya menyimpan keadaan terkini.

```prisma
model Pm2Process {
  id        String   @id @map("_id")
  serverId  String
  app       String
  pmId      Int
  pid       Int?
  status    String   // online | stopped | errored | launching | ...
  restarts  Int
  uptime    Int?     // ms
  cpu       Float?
  mem       Float?   // bytes
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  @@unique([serverId, app])
  @@map("pm2_process")
}
```

### `Pm2Log` → koleksi `pm2_log`

Satu dokumen per baris log. TTL 7 hari.

```prisma
model Pm2Log {
  id       String   @id @map("_id")
  serverId String
  app      String
  stream   String   // "out" | "err"
  ts       DateTime
  message  String
  @@index([serverId, app, ts])
  @@map("pm2_log")
}
```

### `Pm2LogState` → koleksi `pm2_log_state`

Offset pembacaan per file log (kunci `"<app>:<stream>"`), satu dokumen per server, agar
resume setelah restart agent tanpa menduplikasi baris.

```prisma
model Pm2LogState {
  id       String @id @map("_id")
  serverId String @unique
  offsets  Json   // { "app:out": { ino: number, offset: number }, "app:err": { ... } }
  @@map("pm2_log_state")
}
```

### TTL

`scripts/setup-ttl.ts` ditambah (idempotent):

```ts
await db.collection("pm2_log").createIndex(
  { ts: 1 },
  { name: "ttl_pm2_log_ts", expireAfterSeconds: 7 * 24 * 3600 },
);
```

Setelah schema berubah: `bun run db:generate` lalu `bun run db:push` (MongoDB, tanpa migrate).

## 5. Agent: modul `pm2`

### Struktur

- `agent/src/pm2.ts` — `createPm2Collector({ serverId, db, processIntervalMs, logIntervalMs,
  maxLinesPerPoll, pm2Bin })`, mengembalikan `{ start, stop }`.
- `agent/src/types.ts` — tambah tipe `Pm2ProcessDoc`, `Pm2LogDoc`, `Pm2LogState` (offset map),
  dan method baru di interface `MetricDb` (§5.3).
- `agent/src/config.ts` — field config baru (§5.4).
- `agent/src/index.ts` — start/stop collector di bootstrap & shutdown.

### Dua timer

1. **Poll proses** (default `pm2ProcessIntervalMs = 30_000`):
   - `execFile(pm2Bin, ["jlist"])` → parse JSON array.
   - Tiap app: extract `name`, `pm_id`, `pid`, `status` (dari `pm2_env.status`),
     `restarts` (`pm2_env.restart_time`), `uptime` (dari `pm2_env.pm_uptime`, epoch ms),
     `cpu`/`mem` (dari `monit.cpu` / `monit.memory`), dan simpan **log paths**
     `pm2_env.pm_out_log_path` / `pm2_env.pm_err_log_path` ke cache in-memory.
   - `upsertPm2Process` per app; `removePm2Processes(activeApps)` hapus app yang tidak ada lagi.

2. **Poll log** (default `pm2LogIntervalMs = 5_000`):
   - Iterasi cache app → pasangan `(path, stream)`.
   - Baca state dari DB (`getPm2LogState`); untuk tiap file: `fs.stat` → bandingkan inode
     dengan state. **Inode berubah (logrotate)** atau **offset > ukuran file (truncate)** →
     reset offset 0.
   - `fs.createReadStream(path, { start: offset })` → kumpulkan byte baru, pecah per `\n`
     (baris terakhir tanpa newline ditahan sampai baris lengkap / batas poll).
   - Batch insert `Pm2Log` dengan `ts = now + indeks baris (ms)` (urutan stabil), limit
     `pm2MaxLinesPerPoll = 200`.
   - **Offset hanya maju sejauh baris yang berhasil di-insert** → sisa baris terbaca ulang di
     poll berikutnya, tidak ada baris terlewat.
   - Simpan offset baru ke DB (`savePm2LogState`).

### Method `MetricDb` baru

Semua method tidak menerima `serverId` (di-capture dari `config.serverId` di `createMongoDb`, sama seperti `insertMetric`).

| Method | Perilaku |
|--------|----------|
| `upsertPm2Process(doc)` | `doc` = `{ app, pmId, pid, status, restarts, uptime, cpu, mem }`. Upsert by `[serverId, app]` (Mongo `updateOne` + `$set` + `$setOnInsert: { createdAt }`). |
| `removePm2Processes(activeApps: string[])` | Hapus `Pm2Process` server ini yang `app not in activeApps`. |
| `getPm2LogState()` | `{ offsets }` dari `pm2_log_state` (default `{}` jika belum ada). |
| `savePm2LogState(offsets)` | Upsert dokumen `pm2_log_state` (kunci `serverId`). |
| `insertPm2Logs(docs)` | `docs` = `Array<{ app, stream, ts, message }>`; `insertMany` baris log. |

### Config baru (default fallback)

```ts
pm2ProcessIntervalMs: 30_000
pm2LogIntervalMs: 5_000
pm2MaxLinesPerPoll: 200
pm2Bin: "pm2"
collections.pm2Process: "pm2_process"
collections.pm2Log: "pm2_log"
collections.pm2LogState: "pm2_log_state"
```

### Error handling

- Error pada poll proses/log di-catch → log `[pm2] <msg>`, **agent tidak mati**.
- Backoff log spam: jika poll gagal berulang, log ulang hanya saat transisi
  (gagal → sukses → gagal), bukan tiap 5 detik.
- `pm2 jlist` gagal (PM2 tidak terinstall / daemon lain) → jangan tulis proses, lewati poll log
  (tidak ada cache paths), tampilkan "PM2 not detected" di web.
- File log hilang → lewati file tsb, hapus entry offset-nya.

### Limitasi (didokumentasikan di docs/agent.md)

Log PM2 tidak membawa timestamp bawaan kecuali `log_date_format` dikonfigurasi. `ts` baris log
memakai **waktu baca agent** (inkremental per baris). Jadi ketepatan waktu log ≈ waktu agent
membacanya, bukan waktu aplikasi menulisnya.

## 6. Web app: tRPC + UI

### Router `server/trpc/routers/pm2-router.ts` (didaftarkan di `_app.ts`)

Semua `protectedProcedure` + `requireOwnedServer`.

| Procedure | Input | Output |
|-----------|-------|--------|
| `pm2.processes` | `{ serverId }` | `Pm2Process[]` urut `pmId` |
| `pm2.apps` | `{ serverId }` | `string[]` distinct app names (untuk dropdown) |
| `pm2.logs` | `{ serverId, app?, stream?, limit?, cursor? }` | `{ items: Pm2Log[] desc by ts, nextCursor }` |

- `logs`: filter `app`/`stream` opsional; pagination `cursor` = timestamp (`ts < cursor`),
  `limit` default 200. `nextCursor` = `null` jika sudah habis.

### Halaman `/dashboard/[serverId]/logs`

```
app/dashboard/[serverId]/logs/page.tsx            # RSC: prefetch via getServerTrpc (pola server-detail)
features/pm2/components/pm2-logs-view.tsx         # client component: state + tabs + filter
features/pm2/components/pm2-processes.tsx         # tabel/kartu status app
features/pm2/components/pm2-log-viewer.tsx        # list log monospace + load older
```

- Header: **server switcher** (Select, sama seperti `ServerDetail`).
- Tabs: **Processes** | **Logs** (state tab lokal).
  - **Processes**: daftar app → name, `pm_id`, status badge, restarts, uptime
    (`formatDuration`), CPU %, mem (`formatBytes`). Auto-refresh `refetchInterval: 30_000`.
  - **Logs**: filter **app** (`pm2.apps`) + **stream** (all/out/err), list log monospace +
    scrollable, baris `err` berwarna merah, tombol **"Load older"** (cursor pagination).
    Auto-refresh `refetchInterval: 10_000` (tetap mempertahankan scroll).
- Komponen UI memakai `Card`, `Badge`, `Select`, `Button` dari `components/ui/`, helper
  `formatBytes`/`formatDuration` dari `features/server/lib/status`.
- Navigasi: tombol **"PM2 Logs"** di header `ServerDetail` → `/dashboard/[serverId]/logs`.
- Jika tidak ada data proses (PM2 tidak terdeteksi / server baru) → state kosong
  "PM2 not detected" dengan hint cek deploy.

## 7. Deploy script

`scripts/deploy-agent.ts`:
- Tambah field config agent: `pm2ProcessIntervalMs`, `pm2LogIntervalMs`, `pm2MaxLinesPerPoll`,
  `pm2Bin`, plus 3 nama koleksi baru.
- Saat deploy, cek `command -v pm2`; jika tidak ada → cetak **warning non-fatal**
  (fitur men-degrade graceful, deploy tetap sukses).

## 8. Docs update

- `docs/database.md` — tabel koleksi + deskripsi `pm2_process`, `pm2_log`, `pm2_log_state`;
  tambah baris TTL `pm2_log.ts`; contoh dokumen.
- `docs/agent.md` — modul `pm2.ts`, config baru, alur poll proses & log, gotchas
  (offset-in-DB, inode/truncate, backoff spam, limitasi timestamp).
- `docs/architecture.md` — komponen agent `PM2 Collector`, alur data baru, koleksi baru.

## 9. Testing

`agent/src/pm2.test.ts` (bun:test, fake `MetricDb` in-memory + temp files via
`fs.mkdtemp`):

- Parsing `pm2 jlist`: input valid (multi app), status `stopped`/`errored`, field hilang → nilai
  default aman.
- Tail log: baris baru terdeteksi dari offset, offset maju benar, insert batch benar.
- Logrotate: inode berubah → offset reset 0, baris file baru terbaca.
- Truncate: offset > size → reset 0.
- Batas `maxLinesPerPoll`: sisa baris menunggu poll berikutnya, tidak ada yang terlewat
  (offset hanya maju sejauh yang di-insert).
- Baris tanpa newline: ditahan sampai baris lengkap.

Web app tidak punya test runner (konsisten dengan repo — test hanya untuk `agent/`).

Gate: `bun run lint --write`, `bunx tsc --noEmit`, `bun test agent/`.
