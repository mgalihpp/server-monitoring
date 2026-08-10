# Arsitektur VPSentinel

## Komponen

```
┌───────────────────────── VPS pengguna ─────────────────────────┐
│  systemd service: vpsentinel-agent                             │
│  ├── Collector   : systeminformation, tick 15 detik            │
│  ├── Rollup      : agregasi lokal -> metric_rollup 1m / 5m     │
│  ├── Alert Check : bandingkan threshold -> insert Alert        │
│  ├── Config Sync : fetch AlertConfig dari MongoDB (5 menit)    │
│  └── Heartbeat   : update Server.lastSeenAt tiap 60 detik      │
└────────────────────────────────────────────────────────────────┘
                          │ langsung via mongodb driver
                          ▼
                 ┌─────────────────────┐
                 │   MongoDB Atlas     │
                 │  (DB "monitoring")  │
                 │ server / alert_config / metric / metric_rollup / alert
                 └─────────────────────┘
                          ▲
              ┌───────────┴────────────┐
              │   Web app (Next.js)    │
              │  better-auth + tRPC    │
              │  + Prisma (MongoDB)    │
              └────────────────────────┘
```

## Komponen detail

| Komponen | Lokasi | Peran |
|----------|--------|-------|
| **Agent (daemon)** | `agent/` | Berjalan di VPS, mengumpulkan & menulis metrik, evaluasi alert, rollup, heartbeat, dan status/log PM2. |
| **Deploy agent** | `scripts/deploy-agent.ts` | Membuat `Server`+`AlertConfig` via Prisma, bundle agent, upload via SSH, daftarkan systemd. |
| **TTL bootstrap** | `scripts/setup-ttl.ts` | Membuat indeks TTL MongoDB (idempotent) via driver `mongodb`. |
| **Bundle** | `scripts/build-agent.ts` | Bundle agent + deps ke satu file `dist/agent.js` (CJS, node18). |
| **Web app** | `app/`, `features/`, `server/`, `lib/` | Next.js 16 App Router; saat ini auth (better-auth) + tRPC, dashboard belum dibangun. |

## Alur data

1. `deploy-agent.ts` memastikan dokumen `Server` dan `AlertConfig` ada (dibuat via Prisma), lalu membangun bundle dan mengunggahnya ke VPS bersama `config.json` (berisi `serverId`, `token`, `mongodbUri`, interval).
2. Agent start sebagai systemd, membaca `/opt/vpsentinel/config.json`.
3. Agent melakukan bootstrap `registerServer` (validasi token, isi `hostname`/`osInfo`, set `status: active`).
4. Setiap 15 detik (`intervalMs`): `collect()` via systeminformation → `insertMetric`.
5. Setiap 1 menit & 5 menit: window rollup tertutup → `insertRollup`.
6. Setiap tick: evaluasi threshold CPU/memori/disk → `insertAlert` (status `triggered`) / `resolveAlert`.
7. Setiap 60 detik (`heartbeatIntervalMs`): update `Server.lastSeenAt`.
8. Setiap 5 menit (`syncIntervalMs`): fetch `AlertConfig` dari DB → perbarui cache in-memory agent.
9. Setiap 30 detik, PM2 collector menjalankan `pm2 jlist` → upsert status proses dan cache path log.
10. Setiap 5 detik, collector membaca baris baru stdout/stderr dengan offset + inode di `pm2_log_state` → insert ke `pm2_log`.

## Pola kunci

- **Agent menulis langsung ke MongoDB** (bukan lewat API backend). DB URI dibagikan antara web app dan agent.
- **Konfigurasi alert di DB**, disinkronkan oleh agent (bukan file lokal statis).
- **Rollup dengan TTL berbeda** memungkinkan retensi panjang tanpa membengkakkan storage: raw 7 hari, rollup 1m 30 hari, rollup 5m 90 hari (lihat [`database.md`](database.md)).
- **Unit-testable**: `MetricDb` adalah interface, sehingga rollup/alert bisa diuji dengan fake in-memory; collector menerima `SystemInfoApi` yang bisa di-stub.
- **PM2 graceful degradation**: PM2 yang tidak terpasang hanya menonaktifkan data PM2; agent metrik tetap berjalan dan dashboard menampilkan state kosong.

## Pustaka utama

- Agent runtime: `systeminformation`, `mongodb` (driver).
- Agent dev: `esbuild` (bundle), `ssh2` (deploy), `bun-types`.
- Web: `next`, `better-auth`, `@trpc/*`, `@prisma/client`, `react-hook-form`, `lucide-react`.
- Scripts deploy dijalankan dengan `tsx` + Node (bukan Bun) — lihat [`agent.md`](agent.md#why-tsx).
