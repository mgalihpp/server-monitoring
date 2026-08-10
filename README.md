# VPSentinel — Server Monitoring

Monitoring VPS/server via agent Node.js ringan yang berjalan sebagai daemon `systemd` di server, mengumpulkan metrik sistem setiap 15 detik dan menulis langsung ke **MongoDB Atlas**. Dashboard web (Next.js) menampilkan data tersebut.

![VPSentinel Dashboard](.github/dashboard.png)

## Fitur

- **Agent sistemd daemon**: berjalan di VPS, tanpa node_modules (di-bundle jadi satu file), tanpa API gateway — agent menulis langsung ke MongoDB.
- **Metrik lengkap**: CPU (usage, per-core, temp, load), memori (RAM + swap), disk, jaringan (rx/tx + koneksi TCP/UDP), top 10 proses, uptime, info OS.
- **Rollup**: agregasi 1 menit (disimpan 30 hari) & 5 menit (disimpan 90 hari) — hemat storage.
- **Alert threshold**: CPU/memori/disk dikonfigurasi per-server di MongoDB, dievaluasi agent, status `triggered`/`resolved` (cooldown 5 menit).
- **Heartbeat**: `Server.lastSeenAt` diperbarui tiap 60 detik.
- **Deploy sekali**: `bun run deploy:agent` — SSH ke VPS, upload bundle + config + systemd unit, lalu jalankan.
- **Web app**: Next.js 16 App Router + better-auth + tRPC + Prisma (auth + stack siap, dashboard dalam pengembangan).

## Arsitektur

```
┌─────────── VPS ───────────┐
│ vpsentinel-agent (systemd)│        MongoDB Atlas
│  Collector (15s)          │  ───►  server, alert_config,
│  Rollup (1m / 5m)         │         metric, metric_rollup, alert
│  Alert check              │
│  Config sync (5m)         │
│  Heartbeat (60s)          │
└───────────────────────────┘
         ▲
      deploy via SSH
┌───────────────────────────┐
│  Web app (Next.js 16)     │  ◄───  reads MongoDB (via Prisma)
│  better-auth + tRPC       │
└───────────────────────────┘
```

Detail lengkap: [`docs/architecture.md`](docs/architecture.md), [`docs/agent.md`](docs/agent.md), [`docs/database.md`](docs/database.md).

## Requirements

- **bun** (v1.x) — satu-satunya package manager.
- **Node** v18+ (untuk menjalankan bundle agent di VPS).
- MongoDB Atlas (URI di `.env`).
- VPS dengan SSH username/password.

## Getting Started

```bash
bun install           # install deps (menjalankan prisma generate)
bun run dev           # web app di http://localhost:3000
```

### Env (`.env`, gitignored)

Salin dari `.env` yang ada atau buat sendiri dengan kunci berikut:

| Variabel | Diperlukan untuk |
|----------|------------------|
| `DATABASE_URL` | web + agent (Atlas MongoDB URI) |
| `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` | auth |
| `VPS_HOST`, `VPS_PORT`, `VPS_USERNAME`, `VPS_PASSWORD`, `VPS_NAME` | deploy agent |
| `ADMIN_EMAIL` | deploy agent (harus user yang sudah terdaftar) |
| `ADMIN_PASSWORD` | pembuatan admin (optional) |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | notifikasi & digest Telegram |
| `CRON_SECRET` | proteksi route `/api/cron` yang dipanggil GitHub Actions |

### Scheduled jobs (GitHub Actions)

Workflow `.github/workflows/telemetry-alerts.yml` (tiap 5 menit) dan
`telemetry-digest.yml` (harian 07:00 UTC) memanggil `POST /api/cron` di URL deploy.
Tambahkan dua secrets di repo GitHub:

- `APP_URL` — URL web app yang sudah di-deploy (mis. `https://xxx.vercel.app`)
- `CRON_SECRET` — nilai yang sama dengan `CRON_SECRET` di env web app

### Deploy agent ke VPS

```bash
bun run deploy:ttl      # sekali: buat indeks TTL di MongoDB (idempotent)
bun run deploy:agent    # bundle + upload + start systemd service di VPS
```

Setelah deploy:

```bash
ssh user@vps 'systemctl status vpsentinel-agent'
ssh user@vps 'journalctl -u vpsentinel-agent -n 50'
```

## Scripts

| Script | Fungsi |
|--------|--------|
| `bun run dev` | Web app dev server |
| `bun run build` / `start` | Build & start web production |
| `bun run lint --write` | Biome lint + auto-fix |
| `bunx tsc --noEmit` | Typecheck |
| `bun test agent/` | Unit test agent (bun:test) |
| `bun run agent:build` | Bundle agent → `dist/agent.js` |
| `bun run deploy:agent` | Deploy agent ke VPS via SSH (tsx + node) |
| `bun run deploy:ttl` | Bootstrap indeks TTL MongoDB (tsx + node) |
| `bun run db:push` / `db:generate` / `db:studio` | Prisma MongoDB sync & studio |

## Repository layout

```
agent/            # kode agent (src + test)
  src/            # config, collector, rollup, alerts, db, heartbeat, sync, index, types
  test/           # unit tests (bun:test)
scripts/          # build-agent, deploy-agent, setup-ttl
app/ features/ server/ lib/   # web app (Next.js)
prisma/schema.prisma          # model MongoDB
docs/                         # dokumentasi
```

## Testing

Unit test hanya untuk agent (`bun test agent/`), 21 test — config, collector, rollup, alerts — memakai fake `MetricDb`/`SystemInfoApi` in-memory. Web app belum punya test.

## Status / Roadmap

- [x] Auth (better-auth email/password) + tRPC stack
- [x] Agent pengumpul metrik, rollup, alert, heartbeat (deployed ke VPS)
- [x] TTL & retensi data
- [x] Dashboard web (kueri `metric`/`metric_rollup` via tRPC, chart)
- [x] Halaman manajemen server & konfigurasi alert
- [x] Notifikasi (Telegram) — alert threshold, offline/online, digest harian
- [ ] Hardening: restricted MongoDB user untuk agent

## Lisensi

Private / proprietary.
