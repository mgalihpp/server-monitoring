# Design: Dashboard Monitoring (Server List + Detail Grafik)

> **Versi:** 1.0 · **Status:** Approved · **Tanggal:** 2026-08-10

---

## 1. Overview

Membangun dashboard monitoring VPSentinel (iterasi 1): halaman **daftar server** dan halaman
**detail server** dengan grafik tren dari data yang sudah dikumpulkan agent ke MongoDB
(metrik mentah `metric`, rollup `metric_rollup`, status `server`). Alert config/riwayat dan
tambah-server dari UI **di luar scope** iterasi ini (dijadwalkan iterasi 2).

## 2. Goals

- Tampilkan semua server milik user dengan status online/stale/offline dan ringkasan metrik live.
- Halaman detail per server: header info (hostname, OS, uptime), 4 kartu metrik live (CPU, memori,
  disk, network), range picker (1h/6h/24h), 4 grafik tren, dan top processes.
- Data live di-poll 10 detik (kartu/status), grafik di-refresh 30 detik.
- Dukungan light + dark mode via `next-themes` (CSS variables shadcn yang sudah ada).
- Navigasi via shadcn `Sidebar` di layout `/dashboard`.

## 3. Non-Goals (iterasi 2+)

- Kelola alert: ubah `AlertConfig` threshold + daftar riwayat `Alert`.
- Registrasi server dari UI (token + instruksi agent).
- WebSocket real-time push (polling cukup untuk MVP).
- Export data, integrasi Slack/Discord, fitur post-MVP lain dari PRD.

## 4. Routing & Layout

```
app/dashboard/layout.tsx            # SidebarProvider + Sidebar (daftar server + menu)
app/dashboard/page.tsx              # ServerListPage (server component, SSR prefetch server.list)
app/dashboard/page-client.tsx       # ServerListClient
app/dashboard/[serverId]/page.tsx   # ServerDetailPage (SSR prefetch server.detail + metrics.series)
app/dashboard/[serverId]/page-client.tsx  # ServerDetailClient
```

- `app/dashboard/layout.tsx` memakai komponen shadcn `Sidebar` (sudah terinstall):
  item "Dashboard", daftar server milik user (navigasi ke `/dashboard/[id]`), dan ruang untuk
  menu "Alerts" pada iterasi 2.
- Kedua halaman adalah server components yang memanggil `getServerTrpc()` untuk SSR prefetch,
  lalu merender client component yang konsumsi React Query dengan `initialData`.
- `/dashboard/page.tsx` menggantikan stub lama `app/dashboard/dashboard-client.tsx` (hapus file ini).

## 5. tRPC Router: `server-router`

File baru `server/trpc/routers/server-router.ts`, semua `protectedProcedure` (pakai `ctx.prisma`).

| Procedure | Input | Output |
|-----------|-------|--------|
| `server.list` | — | `ServerListItem[]` = servers user + `status` terhitung + metrik terbaru tiap server |
| `server.detail` | `{ serverId }` | `ServerDetail` = server + `AlertConfig` + `status` + metrik terbaru |
| `metrics.latest` | `{ serverId }` | `Metric | null` = dokumen `Metric` terbaru (untuk kartu live) |
| `metrics.series` | `{ serverId, range }` | `SeriesPoint[]` dari `MetricRollup` sesuai range |

**Kepemilikan:** semua procedure memfilter `serverId` milik user (`Server.userId === ctx.session.user.id`).
Server milik user lain → `TRPCError NOT_FOUND` (tidak bocorkan eksistensi).

### 5.1 Status server (`features/server/lib/status.ts`)

Berdasarkan `Server.lastSeenAt` (agent update tiap 60 detik):

| Status | Kondisi |
|--------|---------|
| `online` | `lastSeenAt` dalam 2 menit terakhir |
| `stale` | 2–5 menit yang lalu |
| `offline` | lebih dari 5 menit, atau `lastSeenAt` null |

Helper lain di file yang sama (unit-testable, tanpa dependensi React):
- `formatBytes(n)` → `"1.5 GiB"`, `formatRate` → `"1.2 MB/s"`.
- `formatDuration(seconds)` → uptime `"3d 4h 12m"`.
- `serverStatus(server)` → `{ status, label }`.

### 5.2 Range & bucket (`metrics.series`)

| Range | Bucket | Estimasi titik | Durasi data yang dibutuhkan |
|-------|--------|----------------|------------------------------|
| `1h`  | `1m`   | ~60 | rollup 1m punya data ≥ 1 jam |
| `6h`  | `5m`   | ~72 | rollup 5m punya data ≥ 6 jam |
| `24h` | `5m`   | ~288 | rollup 5m punya data ≥ 24 jam |

Query: `MetricRollup.findMany({ serverId, bucket, startAt >= cutoff, orderBy: startAt asc })`.
Fallback: jika bucket target kosong, fallback ke bucket lain (mis. detail lama hanya punya `1m`,
atau server baru hanya punya `1m`) — ambil data seadanya dalam rentang.

**SeriesPoint:** `{ ts, cpu, mem, disk, netRx, netTx }` diambil dari `avgCpu/avgMem/avgDisk/netRx/netTx`.

## 6. Komponen UI

### 6.1 `/dashboard` (ServerListClient)

- Grid kartu server: nama, hostname (dari `osInfo.hostname`), badge status
  (online=emerald / stale=amber / offline=destructive-zinc), 4 mini-stat live
  (CPU %, mem %, disk %, Rx/Tx) dari `server.list` (yang berisi metrik terbaru).
- Klik kartu → `router.push(/dashboard/${id})`.
- Empty state: ikon + "Belum ada server" + instruksi singkat `bun run deploy:agent`.
- Polling: `trpc.server.list.useQuery(undefined, { refetchInterval: 10_000 })`.

### 6.2 `/dashboard/[serverId]` (ServerDetailClient)

- **Header:** hostname, `distro arch release` + kernel, uptime (`formatDuration`), badge status,
  dan dropdown pilih server lain (jika >1 server).
- **4 kartu live** (`trpc.metrics.latest`, `refetchInterval: 10_000`):
  CPU % (progress), Mem % + `used/total GB`, Disk % (tertinggi antar mount), Network Rx/Tx (`formatRate`).
- **Range picker:** segmented control `1h / 6h / 24h`; mengubah query key `metrics.series`.
- **4 grafik recharts** (`trpc.metrics.series`, `refetchInterval: 30_000`):
  CPU, Memory, Disk (line area), Network (2 line Rx & Tx). Sumbu waktu `ts`, sumbu nilai % / rate.
  Grafik pakai `components/ui/chart.tsx` (shadcn chart) + recharts yang sudah terinstall.
- **Top processes:** tabel 5 besar dari `payload.processes` (dari `metrics.latest`),
  kolom PID, nama, CPU%, mem%.
- **Loading:** skeleton untuk kartu & grafik; **server tak ditemukan** → `notFound()`.

## 7. Data Flow & Polling

1. Server component: `getServerTrpc()` → `server.list` / `server.detail` + `metrics.series` →
   `initialData` pada client query.
2. Client:
   - `trpc.server.list` (list page) & `trpc.metrics.latest` (detail) → `refetchInterval: 10_000`.
   - `trpc.metrics.series` (detail) → `refetchInterval: 30_000`.
3. Range picker hanya mengganti argumen `metrics.series` (query key otomatis berbeda), tanpa reload halaman.
4. React Query menangguhkan polling saat tab tidak aktif (default browser/React Query behaviour).

## 8. Error Handling

- Server bukan milik user → `TRPCError NOT_FOUND`; client menampilkan `notFound()`.
- Gagal fetch (network/5xx) → React Query retry default; UI menampilkan pesan ringan
  + tombol retry; tidak merusak layout.
- Series kosong (server baru) → grafik kosong + label "Menunggu data…".
- Format tak terduga pada `payload` (data lama) → helper baca defensif (`?.` + default 0).

## 9. Testing

- **Unit test** (bun:test, pola mengikuti `agent/`): `features/server/lib/status.test.ts`
  menguji `serverStatus` (online/stale/offline), `formatBytes`, `formatDuration`.
- **Verifikasi manual:** `bun run lint --write`, `bunx tsc --noEmit`, `bun run dev`.
- Tidak ada test web end-to-end pada iterasi ini.

## 10. Acceptance Criteria

1. `/dashboard` menampilkan daftar server user dengan badge status yang benar
   (online < 2 mnt, stale 2–5 mnt, offline > 5 mnt).
2. `/dashboard/[id]` menampilkan header (hostname/OS/uptime), 4 kartu live, range picker,
   4 grafik tren, dan top processes dari data nyata agent.
3. Polling berjalan: kartu live & status refresh tiap 10 detik, grafik tiap 30 detik.
4. Range picker berpindah antara 1h/6h/24h dan memuat bucket yang sesuai (1m / 5m).
5. Server milik user lain menghasilkan 404, bukan data.
6. Empty state muncul saat user belum punya server.
7. Light + dark mode berfungsi (toggle `next-themes` yang sudah ada).
8. `bun run lint --write` dan `bunx tsc --noEmit` lolos.

## 11. Risks & Notes

- **Bucket fallback:** server yang baru didaftarkan hanya punya rollup `1m` — range 6h/24h
  butuh fallback agar tidak tampak kosong.
- **Volume titik 24h (~288)**: recharts mampu menangani; jika lambat, downsampling dapat
  ditambahkan kemudian.
- **`payload.processes`** hanya ada di metrik terbaru (bukan di rollup) — top processes
  diambil dari `metrics.latest`, bukan dari `metrics.series`.
- Stub lama `app/dashboard/dashboard-client.tsx` dihapus; pastikan tidak ada import tersisa.
