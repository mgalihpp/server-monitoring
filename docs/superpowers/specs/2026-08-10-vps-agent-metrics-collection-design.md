# Design: VPS Agent Metric Collection (Node.js agent → MongoDB)

> **Versi:** 1.0 · **Status:** Approved · **Tanggal:** 2026-08-10

---

## 1. Overview

Rancangan pengumpulan metrik VPS untuk aplikasi **VPSentinel**. Sebuah agent Node.js
berjalan sebagai daemon (`systemd`) di dalam VPS pengguna, mengumpulkan metrik sistem
secara lengkap (CPU, memori, disk, jaringan, proses, uptime, info OS, suhu) setiap
15 detik, lalu **menulis langsung ke MongoDB Atlas** (bukan melalui API backend).
Agent juga mengevaluasi ambang batas alert dan menghasilkan ringkasan (rollup) metrik.

## 2. Goals

- Agent ringan berbasis Node.js yang berjalan 24/7 di VPS via `systemd`.
- Koleksi metrik lengkap tapi ringkas via library `systeminformation`.
- Data ditulis langsung ke MongoDB (agent ↔ DB), tanpa gateway API.
- Evaluasi threshold & pembuatan alert terjadi di agent (konfigurasi dari MongoDB).
- Rollup metrik (1 menit & 5 menit) dengan TTL berbeda untuk hemat storage.
- Deployment sekali via SSH (`curl | bash`); tidak memerlukan komputer lokal menyala.

## 3. Non-Goals (out of scope)

- Implementasi dashboard / halaman web (fitur `servers.list`, `metrics.fetchRealTime`,
  dsb. dibangun di siklus terpisah).
- Kirim notifikasi email (belum ada email provider); MVP menyimpan alert di DB
  (in-app). Webhook email (Resend) ditandai opsional.
- WebSocket push real-time ke frontend.
- Agent native untuk OS Windows.
- Dukungan pull-by-SSH (backend menarik metrik dari agent).

## 4. Keputusan Arsitektur (hasil brainstorming)

| No | Keputusan | Pilihan |
|----|-----------|---------|
| 1 | Bahasa agent | Node.js (satu ekosistem dengan backend) |
| 2 | Komunikasi | Agent menulis langsung ke MongoDB Atlas |
| 3 | Logika alert | Di agent (bandingkan threshold, insert `Alert`) |
| 4 | Deployment | `systemd` service di VPS; SSH hanya untuk install |
| 5 | Cakupan metrik | Lengkap tapi ringkas (CPU, RAM, swap, disk, net, proses, uptime, OS, temp) |
| 6 | Interval & retensi | 15 detik raw (TTL 7 hari) → rollup 1m (TTL 30 hari) → 5m (TTL 90 hari) |
| 7 | Metode koleksi | Library `systeminformation` |
| 8 | Sinkronisasi config | Agent fetch `AlertConfig` dari MongoDB tiap 5 menit + cache lokal |

## 5. Arsitektur

```
┌──────────────────────────── VPS ────────────────────────────┐
│  systemd service: vpsentinel-agent (Node.js)                │
│  ├── Collector   : systeminformation, tick 15 detik         │
│  ├── Rollup      : agregasi lokal → metric_rollup 1m / 5m   │
│  ├── Alert Check : bandingkan threshold → insert Alert       │
│  ├── Config Sync : fetch AlertConfig dari MongoDB (5 menit)  │
│  │                 + cache lokal (file .json)               │
│  └── Heartbeat   : update Server.lastSeenAt tiap 60 detik   │
└─────────────────────────────────────────────────────────────┘
```

```
[Web App] --tRPC--> [Next.js backend] ---- MongoDB Atlas ----
                                                     │
                                                     ├─ server (docs server milik user)
                                                     ├─ alert_config (threshold)
                                                     ├─ metric (raw, 15 detik, TTL 7 hari)
                                                     ├─ metric_rollup (1m TTL 30 hari, 5m TTL 90 hari)
                                                     └─ alert (histori notifikasi)
                                                     │
[VPS] agent ── langsung tulis/baca MongoDB ──────────┘
```

## 6. Alur Data

1. **Registrasi server**: Web app membuat dokumen `server` (generate `token` + `_id`).
   User menyalin command install dari dashboard.
2. **Install**: User SSH sekali, menjalankan `curl | bash`. Skrip mengunduh agent,
   menulis file config (`SERVER_ID`, `TOKEN`, `MONGODB_URI`), mendaftarkan systemd service.
3. **Start**: Agent menyinkronkan config dari DB (verifikasi token), mengisi `server`
   dengan info hostname/OS, mulai tick 15 detik.
4. **Collect**: `systeminformation` mengambil metrik → insert `metric` + update heartbeat.
5. **Rollup**: Agent mengakumulasi di memori, flush tiap 1 menit → rollup `1m`,
   tiap 5 menit → rollup `5m`.
6. **Alert**: Agent membandingkan threshold dari `alert_config` (cache lokal 5 menit);
   jika breach, insert `alert` + notifikasi in-app (email opsional via Resend).
7. **Display**: Dashboard membaca via tRPC — real-time dari `metric` terbaru, history
   dari rollup `1m`/`5m`.

## 7. Skema Data (Prisma, MongoDB)

```prisma
model Server {
  id         String   @id @map("_id")
  name       String
  ipAddress  String?
  token      String   @unique          // identitas agent
  userId     String                    // pemilik
  hostname   String?
  osInfo     Json?                     // platform, distro, kernel, arch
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
  ts       DateTime @index
  payload  Json              // seluruh metrik detail
  @@index([serverId, ts])
  @@map("metric")
}

model MetricRollup {
  id       String   @id @map("_id")
  serverId String
  bucket   String            // "1m" | "5m"
  startAt  DateTime
  avgCpu   Float
  avgMem   Float
  avgDisk  Float
  maxCpu   Float
  maxMem   Float
  netRx    Float             // rata-rata bytes/detik
  netTx    Float
  payload  Json
  @@index([serverId, bucket, startAt])
  @@map("metric_rollup")
}

model Alert {
  id        String   @id @map("_id")
  serverId  String
  type      String             // cpu | memory | disk
  value     Float
  threshold Float
  status    String   @default("triggered")  // triggered | resolved
  createdAt DateTime @default(now())
  @@index([serverId, createdAt])
  @@map("alert")
}
```

## 8. TTL Index (dibuat di luar Prisma schema)

Prisma MongoDB tidak mendukung deklarasi TTL di schema; dibuat via `db.runCommand`
saat setup (script bootstrap):

| Koleksi | Filter | expireAfterSeconds |
|---------|--------|-------------------|
| `metric` | `{ ts: 1 }` | 604800 (7 hari) |
| `metric_rollup` bucket `1m` | `{ startAt: 1 }` | 2592000 (30 hari) |
| `metric_rollup` bucket `5m` | `{ startAt: 1 }` | 7776000 (90 hari) |

Catatan: `metric_rollup` memakai partial TTL index (sparse/partialFilterExpression
pada `bucket`) karena dua TTL berbeda dalam satu koleksi.

## 9. Payload Metrik (Json pada `Metric`)

```jsonc
{
  "cpu":  { "usage": 42.3, "load": [0.8, 0.6, 0.5], "temp": 55.2, "perCore": [41, 43] },
  "memory": { "total": 16777216, "used": 8000000, "usedPercent": 47.6,
              "swap": 2000000, "swapUsedPercent": 5.2 },
  "disk": [ { "fs": "/dev/sda1", "mount": "/", "size": 51200, "used": 21000,
              "usePercent": 41.0 } ],
  "network": { "rxBytesPerSec": 15200, "txBytesPerSec": 3100,
               "connections": { "tcp": 42, "udp": 3 } },
  "processes": [ { "pid": 1, "name": "systemd", "cpu": 0.1, "mem": 0.3 } ],
  "uptime": 86400,
  "os": { "hostname": "vps-01", "distro": "Ubuntu", "release": "24.04",
          "arch": "x64", "kernel": "6.8.0" }
}
```

## 10. Keamanan

- Agent menggunakan **MongoDB user terbatas** (readWrite hanya pada database
  VPSentinel), bukan URI aplikasi utama dengan hak penuh.
- Token per-server (`Server.token`) untuk identitas agent; dapat dirotasi.
- Nilai sensitif (token, URI) disimpan di file config dengan permission `0600`.
- `osInfo`/payload tidak memuat data rahasia; proses dilimitasi ke top-N.

## 11. Komponen Agent (modul)

| Modul | Tanggung jawab |
|-------|----------------|
| `config.ts` | Baca file config lokal, validasi env (SERVER_ID, TOKEN, MONGODB_URI) |
| `collector.ts` | `systeminformation` → satu payload metrik per tick |
| `rollup.ts` | Akumulasi buffer → flush `1m`/`5m` ke DB |
| `alerts.ts` | Evaluasi threshold, insert `Alert`, dedup/resolve |
| `db.ts` | Koneksi MongoDB (driver resmi), insert & query kecil |
| `sync.ts` | Fetch `AlertConfig` + verifikasi token, tulis cache lokal |
| `heartbeat.ts` | Update `Server.lastSeenAt` tiap 60 detik |
| `index.ts` | Orkestrasi: timer utama, graceful shutdown, logging |

## 12. Error Handling

- Collector gagal → log, lewati tick, jangan crash (proses lanjut).
- Koneksi DB putus → reconnect dengan backoff eksponensial (retry).
- Insert gagal → buffer retry; jika persist, tulis log lokal.
- Threshold breach berulang → dedup (jangan spam; resolve saat normal kembali).

## 13. Kriteria Penerimaan

- Agent dapat diinstall di VPS Ubuntu (dan distro utama) via satu perintah `curl | bash`.
- Agent menulis dokumen `metric` baru setiap ≤15 detik; `metric` terlihat di MongoDB.
- Rollup `1m` & `5m` terisi; TTL aktif sesuai ketentuan.
- Ubah threshold di web → agent memakai nilai baru dalam ≤5 menit.
- Ketika CPU/mem/disk melebihi threshold, dokumen `Alert` tercipta dengan status
  `triggered`, dan berubah `resolved` saat kembali normal.
- `Server.lastSeenAt` ter-update ≤60 detik setelah agent berjalan.

## 14. Risiko & Mitigasi

| Risiko | Dampak | Mitigasi |
|--------|--------|----------|
| URI MongoDB bocor dari VPS | Akses DB tak sah | User DB terbatas + file config 0600 |
| Agent crash / tak restart | Data monitoring terputus | systemd `Restart=always` |
| Volume data besar (15 detik) | Biaya storage naik | Rollup + TTL; payload ringkas |
| `systeminformation` error di kernel tertentu | Tick gagal | Try/catch per-tick, fallback fields |
| Threshold berubah drastis | Alert salah/tidak ada | Sync 5 menit + cache lokal
