# Agent VPS (vpsentinel-agent)

Agent Node.js yang berjalan sebagai daemon `systemd` di VPS pengguna, mengumpulkan metrik sistem dan menulisnya langsung ke MongoDB Atlas.

## Struktur modul

| File | Tanggung jawab |
|------|----------------|
| `agent/src/types.ts` | Tipe bersama: `MetricPayload`, `RollupDoc`, `AlertConfig`, `AlertType`, `MetricDb` (abstraksi DB), `Bucket`. |
| `agent/src/config.ts` | `loadConfig(path?)` membaca & memvalidasi JSON config (default `/opt/vpsentinel/config.json`, atau `AGENT_CONFIG_PATH`). |
| `agent/src/collector.ts` | `createCollector()` → `collect(): Promise<MetricPayload>` via `systeminformation`. Pure `buildPayload(raw)` untuk test. |
| `agent/src/rollup.ts` | `createRollupAccumulator({ bucket, windowMs, serverId, db })` → window in-memory, flush saat tertutup. |
| `agent/src/alerts.ts` | `createThresholdEvaluator({ serverId, getConfig, db, cooldownMs? })` → eval threshold tiap tick. |
| `agent/src/db.ts` | `createMongoDb(config)` → implementasi `MetricDb` via driver `mongodb`. |
| `agent/src/heartbeat.ts` | `startHeartbeat(db, intervalMs)` → update `Server.lastSeenAt`; error di-swallow. |
| `agent/src/sync.ts` | `startConfigSync(db, intervalMs, onChange)` → poll `AlertConfig`, log tiap perubahan. |
| `agent/src/pm2.ts` | `createPm2Collector(...)` → poll status PM2 dan tail stdout/stderr dengan offset persisten. |
| `agent/src/index.ts` | `main()` — orchestrate semuanya (bootstrap, tick loop, shutdown handlers). |

## Konfigurasi

File JSON di `/opt/vpsentinel/config.json` (dibuat oleh deploy script, chmod 600). Field yang dikenal:

```jsonc
{
  "serverId": "uuid",                 // wajib
  "token": "hex-64",                  // wajib (Server.token)
  "mongodbUri": "mongodb+srv://...",  // wajib
  "dbName": "monitoring",             // default "monitoring"
  "collections": { /* koleksi monitoring + pm2_process, pm2_log, pm2_log_state */ },
  "intervalMs": 15000,                // tick koleksi
  "syncIntervalMs": 300000,           // sync AlertConfig
  "heartbeatIntervalMs": 60000,       // heartbeat
  "pm2ProcessIntervalMs": 30000,
  "pm2LogIntervalMs": 5000,
  "pm2MaxLinesPerPoll": 200,
  "pm2Bin": "pm2"
}
```

Field yang hilang → fallback default; `serverId`/`token`/`mongodbUri` wajib (error jika kosong).

## Payload metrik (`MetricPayload`)

```ts
{
  cpu:      { usage, load[3], temp|null, perCore[] },
  memory:   { total, used, usedPercent, swap, swapUsedPercent },
  disk:     [{ fs, mount, size, used, usePercent }],
  network:  { rxBytesPerSec, txBytesPerSec, connections: { tcp, udp } },
  processes:[{ pid, name, cpu, mem }],   // top 10 by cpu
  uptime:   seconds,
  os:       { hostname, distro, release, arch, kernel }
}
```

## Logika

### Rollup
- Dua accumulator: `1m` (window 60s) dan `5m` (window 300s).
- Setiap `add(ts, payload)` menambah sampel; saat `now - windowStart >= windowMs`, doc `RollupDoc` (avg/max per metrik + payload terakhir) di-insert, lalu window di-reset **ke timestamp sampel saat ini** (bukan `null`).
- Diuji dengan fake `MetricDb` in-memory (15 test).

### Alert
- Setiap tick memeriksa `cpu.usage`, `memory.usedPercent`, `disk` (rata-rata `usePercent`) terhadap threshold dari `AlertConfig`.
- Breach → `insertAlert` (status `triggered`), di-dedupe oleh cooldown (default 5 menit) hingga kembali normal.
- Kembali normal → `resolveAlert` (semua `triggered` utk tipe itu jadi `resolved`).
- Jika `enabled: false` → evaluasi di-skip.
- Diuji dengan fake DB (21 test total).

### PM2
- Setiap 30 detik agent menjalankan `pm2 jlist`, meng-upsert status proses, menghapus app yang sudah tidak aktif, dan menyimpan path stdout/stderr di cache.
- Setiap 5 detik agent men-tail file log dari offset terakhir. State `{ ino, offset }` disimpan di `pm2_log_state` sehingga restart agent tidak menggandakan baris.
- Inode yang berubah (logrotate) atau offset yang lebih besar dari ukuran file (truncate) mereset pembacaan ke byte 0. Baris terakhir tanpa newline ditahan sampai lengkap.
- Maksimal 200 baris per poll. Offset hanya maju setelah `insertMany` berhasil; file yang hilang dilewati dan state-nya dihapus.
- Error PM2 dilog sekali saat transisi gagal dan sekali saat pulih. PM2 tidak terpasang atau daemon tidak tersedia tidak menghentikan agent; dashboard menampilkan `PM2 not detected`.
- Fitur ini menggunakan satu `PM2_HOME`/user, bukan banyak daemon PM2 per user.
- Timestamp log adalah waktu agent membaca baris, bukan waktu aplikasi menulisnya.

### Error handling
- `tick()` membungkus error → log `[agent] tick failed: ...`, agent tidak mati.
- Heartbeat & sync menangkap error sendiri.
- systemd `Restart=always` meng-handle crash.

## Deployment

### Persyaratan env (`.env`, gitignored)

```
DATABASE_URL        # MongoDB Atlas URI
VPS_HOST, VPS_PORT, VPS_USERNAME, VPS_PASSWORD
VPS_NAME            # nama server (unik)
ADMIN_EMAIL         # email user yang ada di DB (untuk Server.userId)
```

### Alur `bun run deploy:agent` (`scripts/deploy-agent.ts`)

1. Validasi env wajib.
2. `ensureServer()`: cari `Server` by `name = VPS_NAME`; jika belum ada, buat dengan `id = randomUUID()`, `token = randomBytes(32).hex`, `userId` dari `ADMIN_EMAIL` (harus user yang sudah terdaftar). Upsert `AlertConfig` default (cpu/mem/disk = 90, enabled).
3. Bundle agent → `dist/agent.js` (esbuild, CJS, node18).
4. Tulis `dist/agent-config.json`.
5. SSH (ssh2, password auth): `mkdir -p /opt/vpsentinel`; pastikan `node` ada (kalau tidak, install via nodesource).
6. SFTP upload `agent.js` → `/opt/vpsentinel/agent.js` dan `config.json` (chmod 600).
7. SFTP upload systemd unit → `/etc/systemd/system/vpsentinel-agent.service`.
8. Cek `command -v pm2`; jika tidak ada, cetak warning non-fatal.
9. `systemctl daemon-reload && systemctl enable vpsentinel-agent && systemctl restart vpsentinel-agent`; cetak `Service status: active` dan `Server id: <id>`.

> Script idempotent untuk server yang sama (re-deploy tidak membuat `Server` baru).

### Operasional di VPS

```bash
systemctl status vpsentinel-agent      # status layanan
journalctl -u vpsentinel-agent -n 50   # lihat log agent (tick, sync, heartbeat)
ls -l /opt/vpsentinel/                 # agent.js + config.json (600)
```

## Deploy script vs Bun (kenapa `tsx`?)

- `scripts/setup-ttl.ts` dan `scripts/deploy-agent.ts` **harus dijalankan dengan `tsx` + Node**, bukan Bun. Driver `mongodb` (transitif `bson`) memanggil `node:v8 isBuildingSnapshot` yang belum diimplementasikan Bun 1.3.14 → `NotImplementedError`.
- Karena `package.json` tidak `"type": "module"`, `tsx` memperlakukan file sebagai CJS → **dilarang top-level await** di `scripts/*.ts`; bungkus dengan `async function main()`.
- `tsx` tidak otomatis membaca `.env` → wajib `--env-file=.env` (sudah di npm scripts).
- `tsx` menyelesaikan path alias `@/*` dari tsconfig secara otomatis.

## Gotchas / deviasi dari plan

- `systeminformation.time()` **sinkron** (bukan Promise) → dipanggil terpisah dari `Promise.all` di `collect()`.
- `systeminformation` tidak punya default export — pakai named exports + `import si from` (berfungsi via esModuleInterop).
- Rollup reset `windowStart = now` (bukan `null`) — sesuai dengan test plan.
- systemd unit harus di-upload via SFTP; `printf '%s' $(JSON.stringify(unit))` menulis literal `\n` → `Invalid section header '[Unit]\nDescription=...'`.
- Index TTL memakai nama eksplisit (`ttl_metric_ts`, `ttl_rollup_1m`, `ttl_rollup_5m`) — dua partial index di `startAt` akan bentrok nama auto `startAt_1`.
- `cpu-features` (optional native dep ssh2) gagal build di Windows (tidak ada MSVC) — aman, ssh2 fallback ke crypto JS; di-`bun pm trust`.
