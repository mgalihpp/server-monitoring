# Database VPSentinel (MongoDB)

Database MongoDB Atlas bernama **`monitoring`** (nilai dari `DATABASE_URL` di `.env`). Schema dikelola oleh **Prisma** (provider `mongodb`), koleksi didefinisikan di `prisma/schema.prisma`.

> Prisma + MongoDB = **tidak ada migrasi**. Setelah mengubah schema: `bun run db:generate` lalu `bun run db:push`. Jangan gunakan `prisma migrate`.

## Koleksi

| Koleksi | Model | Diisi oleh | Tujuan |
|---------|-------|-----------|--------|
| `user` | `User` | better-auth | Akun pengguna (auth). |
| `session` | `Session` | better-auth | Sesi login. |
| `account` | `Account` | better-auth | Akun/credential (password). |
| `verification` | `Verification` | better-auth | Verifikasi email. |
| `server` | `Server` | deploy script + agent | Daftar server; `token`, `hostname`, `osInfo`, `status`, `lastSeenAt`. |
| `alert_config` | `AlertConfig` | deploy script | Threshold alert per server (satu per server). |
| `metric` | `Metric` | agent | Metrik mentah, satu dokumen per tick (15 detik). |
| `metric_rollup` | `MetricRollup` | agent | Rollup agregat 1m / 5m. |
| `alert` | `Alert` | agent | Riwayat alert (triggered / resolved). |

## Kunci desain

- **Semua id adalah `String`** (`@id @map("_id")`), termasuk model auth. **Jangan pakai `@db.ObjectId`** — agent dan better-auth bekerja dengan id string.
- Tidak ada relasi Prisma antar model monitoring (`serverId` disimpan sebagai string polos). Agent menulis `serverId` apa adanya.
- `Server.token` unik (`@unique`) — dihasilkan `randomBytes(32).toString("hex")` oleh deploy script, dipakai agent untuk `registerServer` (validasi token) tapi tidak dicek di setiap insert metrik.

## TTL & retensi

TTL dibuat oleh `scripts/setup-ttl.ts` via driver `mongodb` (bukan Prisma — Prisma MongoDB tidak mendukung TTL). Script **idempotent**, jalankan ulang aman:

```bash
bun run deploy:ttl   # = tsx --env-file=.env scripts/setup-ttl.ts
```

| Koleksi | Index | Key | expireAfterSeconds | Partial filter | Retensi |
|---------|-------|-----|--------------------|----------------|---------|
| `metric` | `ttl_metric_ts` | `ts` | 604800 (7 hari) | — | raw disimpan 7 hari |
| `metric_rollup` | `ttl_rollup_1m` | `startAt` | 2592000 (30 hari) | `{ bucket: "1m" }` | rollup 1m 30 hari |
| `metric_rollup` | `ttl_rollup_5m` | `startAt` | 7776000 (90 hari) | `{ bucket: "5m" }` | rollup 5m 90 hari |

Partial TTL index memungkinkan satu koleksi (`metric_rollup`) punya dua kebijakan kedaluwarsa berbeda berdasarkan nilai `bucket`.

> Nama index eksplisit **wajib**: dua partial index pada field yang sama (`startAt`) akan bentrok dengan nama auto-generated `startAt_1`. Kalau bentrok terjadi (MongoServerError `Index key pattern already exists`), drop index lama dulu sebelum re-run.

## Contoh dokumen

### `server`

```json
{
  "_id": "ad939984-...",
  "name": "stunob",
  "ipAddress": "...",
  "token": "hex-64",
  "userId": "...",
  "hostname": "stunob.bot.com",
  "osInfo": { "hostname": "stunob.bot.com", "distro": "...", "release": "...", "arch": "x64", "kernel": "..." },
  "status": "active",
  "lastSeenAt": "2026-08-10T...",
  "createdAt": "2026-08-10T..."
}
```

### `alert_config`

```json
{
  "_id": "...",
  "serverId": "ad939984-...",
  "thresholdCpu": 90,
  "thresholdMem": 90,
  "thresholdDisk": 90,
  "enabled": true
}
```

### `metric`

```json
{
  "_id": "...",
  "serverId": "ad939984-...",
  "ts": "2026-08-10T...",
  "payload": { "cpu": { ... }, "memory": { ... }, "disk": [ ... ], "network": { ... }, "processes": [ ... ], "uptime": 12345, "os": { ... } }
}
```

### `metric_rollup`

```json
{
  "_id": "...",
  "serverId": "ad939984-...",
  "bucket": "1m",
  "startAt": "2026-08-10T...",
  "avgCpu": 3.4, "avgMem": 57.2, "avgDisk": 20.1,
  "maxCpu": 91.7, "maxMem": 59.0,
  "netRx": 1234, "netTx": 567,
  "payload": { ... }
}
```

### `alert`

```json
{
  "_id": "...",
  "serverId": "ad939984-...",
  "type": "cpu",
  "value": 91.7,
  "threshold": 90,
  "status": "triggered",   // atau "resolved"
  "createdAt": "2026-08-10T..."
}
```

## Kueri yang berguna

```js
// metrik mentah terbaru
db.metric.find({ serverId: "<id>" }).sort({ ts: -1 }).limit(5)

// rollup 1m terbaru
db.metric_rollup.find({ serverId: "<id>", bucket: "1m" }).sort({ startAt: -1 }).limit(5)

// alert aktif
db.alert.find({ serverId: "<id>", status: "triggered" })

// cek TTL
db.metric.getIndexes()
db.metric_rollup.getIndexes()
```
