# Design: Alerting & Notifications

> **Versi:** 1.0 · **Status:** Approved · **Tanggal:** 2026-08-10

---

## 1. Overview

Iterasi 2 dari dashboard monitoring VPSentinel: menambahkan **halaman Alerts** (kelola threshold
per server + riwayat alert) dan **notifikasi Telegram** (alert threshold triggered/resolved,
server offline/online, serta ringkasan harian/digest). Agent sudah mengevaluasi threshold dan
menulis dokumen `Alert` (triggered/resolved) ke MongoDB; pekerjaan web adalah menyediakan UI
kelola, membaca `Alert`, dan mengirim notifikasi.

## 2. Goals

- Halaman `/alerts`: setiap server direpresentasikan sebagai **Accordion collapsible** berisi
  form edit `AlertConfig` (threshold CPU/memori/disk + toggle enabled) dan riwayat alert server tsb.
- Router tRPC `alerts` untuk list/edit config serta riwayat & alert aktif, semua `protectedProcedure`.
- Notifikasi Telegram untuk: alert threshold (triggered + resolved), server offline (heartbeat
  habis), server kembali online, dan digest harian.
- Scheduler **GitHub Actions** (gratis, plan apa pun) memanggil route handler `/api/cron`
  (diproteksi secret) untuk job `alerts` (tiap 5 menit) dan job `digest` (harian 07:00 UTC).
- Deteksi offline menulis `Server.status = "offline"` dan back ke `"active"`, sehingga badge
  status di dashboard langsung akurat tanpa perubahan UI dashboard.
- Test (bun): formatter pesan Telegram + logika deteksi offline (pure functions di `lib/`).

## 3. Non-Goals

- Notifikasi via email (butuh provider baru; dicatat untuk cycle berikutnya).
- Auth Telegram / multiple chat id — Telegram dikirim ke satu `TELEGRAM_CHAT_ID`.
- Registrasi server dari UI (sudah di scope iterasi lain).
- Halaman detail alert per-server terpisah (cukup accordion di satu halaman).
- Retry/antrian pesan gagal kirim (fail → log, coba lagi pada run berikutnya).

## 4. Halaman `/alerts`

```
app/alerts/layout.tsx               # Render DashboardShell (shell yang sama dengan /dashboard) → sidebar tetap tampil
app/alerts/page.tsx                 # Server component, SSR prefetch alerts.list + alerts.open
features/alerts/components/alerts-page-client.tsx   # state + Accordion per server
features/alerts/components/server-alert-item.tsx    # 1 accordion item: form threshold + riwayat
features/alerts/components/alert-history.tsx        # tabel riwayat alert
features/alerts/components/open-alerts-banner.tsx   # ringkasan alert aktif (triggered, unresolved)
```

- Nav: menu "Alerts" di `Sidebar` (dashboard shell), di bawah daftar server.
- Setiap accordion item: header = nama server + `StatusBadge` + jumlah alert aktif; body =
  form threshold + toggle + tombol simpan, lalu `AlertHistory`.
- Form: react-hook-form + `Controller` (controlled) + `useTransition` — pola yang sudah
  ditetapkan di repo. Simpan sukses → `sonner` toast.
- Layout konsisten dengan halaman dashboard (bg/`rounded-2xl`/`border-border/70`).

## 5. tRPC Router: `alerts`

File baru `server/trpc/routers/alerts-router.ts`, semua `protectedProcedure` (pakai `ctx.prisma`),
memfilter kepemilikan `Server.userId === ctx.session.user.id` (server orang lain → `NOT_FOUND`).

| Procedure | Input | Output |
|-----------|-------|--------|
| `alerts.list` | — | `ServerAlertView[]` = per server: `{ server, alertConfig, openCount }` |
| `alerts.updateConfig` | `{ serverId, thresholdCpu?, thresholdMem?, thresholdDisk?, enabled? }` | `AlertConfig` hasil update |
| `alerts.history` | `{ serverId, limit? }` | `Alert[]` terbaru (default 50) |
| `alerts.open` | — | `OpenAlert[]` = alert `status: "triggered"` (semua server) |

- `alerts.updateConfig`: upsert `AlertConfig` (agent membaca via sync 5 menit, jadi tidak perlu
  push real-time).
- Registrasi di `server/trpc/routers/_app.ts`.

## 6. Telegram Notification (web-side)

File di `features/alerts/lib/`:

- `telegram.ts` — `sendTelegramMessage(botToken, chatId, text): Promise<boolean>` pakai `fetch`
  ke `https://api.telegram.org/bot<token>/sendMessage` (no library baru). `parse_mode: "HTML"`.
- `formatters.ts` — pure functions:
  - `formatAlertMessage({ serverName, type, status, value, threshold })` → pesan triggered/resolved.
  - `formatOfflineMessage(serverName)` / `formatOnlineMessage(serverName)`.
  - `formatDigest({ servers, generatedAt, tz })` → ringkasan semua server (nama, status,
    CPU/mem/disk terakhir, jumlah alert aktif).
- `run-jobs.ts` — `runAlertsJob(prisma, now)` dan `runDigestJob(prisma, now)`; keduanya
  menerima `sendMessage` sebagai dependency (injectable untuk test).

**Menghindari kirim dobel:** tambah kolom `notified` (Boolean) di model `Alert`. Agent diubah
agar `insertAlert` menulis `notified: false` dan `resolveAlert` meng-set `{ status: "resolved",
notified: false }` (reset flag supaya transisi resolved ikut ter-notif). Job mengambil alert
`notified != true` (status `triggered` atau `resolved`), kirim Telegram, lalu `updateMany`
set `notified: true`. Alert yang dibuat agent tanpa field `notified` (dokumen lama / race)
tetap terpilih karena `notified != true` bernilai true di MongoDB untuk field yang hilang.

**Pesan:**
- triggered (threshold): `🔴 <server>: CPU 95.2% (threshold 90%)`
- resolved: `🟢 <server>: CPU kembali normal`
- offline: `📡 <server> offline — tidak ada heartbeat`
- online: `📡 <server> kembali online`
- digest: blok ringkasan berformat.

## 7. Job terjadwal (GitHub Actions → `/api/cron`)

- Route handler `app/api/cron/route.ts` (POST). Wajib header `x-cron-secret === env.CRON_SECRET`,
  selain itu → 401. `?job=alerts` → `runAlertsJob`; `?job=digest` → `runDigestJob`. Return JSON
  `{ ok, ... }`; error → 500 (supaya GitHub Actions menandai run gagal).
- Env baru: `CRON_SECRET` (di `.env` + `README.md` table).
- GitHub secrets: `APP_URL` (mis. `https://xxx.vercel.app`) dan `CRON_SECRET`.
- Dua workflow kecil di `.github/workflows/`:
  - `telemetry-alerts.yml` — `on: schedule: */5 * * * *` → `curl -X POST "$APP_URL/api/cron?job=alerts" -H "x-cron-secret: $CRON_SECRET"`.
  - `telemetry-digest.yml` — `on: schedule: 0 7 * * *` (UTC) → `curl ... ?job=digest`.

**Job `alerts` (tiap 5 menit):**
1. **Offline detection:** untuk tiap server, hitung waktu sejak `lastSeenAt`.
   - `lastSeenAt` hilang ATAU lebih tua dari `OFFLINE_AFTER_MS` (5 menit) dan `status != "offline"`
     → set `status = "offline"`, insert `Alert { type: "offline", status: "triggered", value: 0,
     threshold: 0, notified: true }`, kirim notif offline. `notified: true` di-set langsung agar
     step threshold-alert di bawah TIDAK mengirim ulang pesan ini.
   - `lastSeenAt` baru-baru ini (≤5 menit) dan `status == "offline"` → set `status = "active"`,
     insert `Alert { type: "online", status: "resolved", notified: true }`, kirim notif online.
2. **Threshold alerts:** ambil alert `notified != true`, kirim pesan sesuai status, tandai `notified: true`.

**Job `digest` (harian 07:00 UTC):** kumpulkan semua server + metrik terakhir (CPU/mem/disk)
+ jumlah alert aktif → `formatDigest` → `sendTelegramMessage`.

Konstanta: `OFFLINE_AFTER_MS = 5 * 60_000` — sama dengan `STALE_WINDOW_MS` di
`features/server/lib/status.ts` (heartbeat agent tiap 60 detik, jadi ~5 heartbeat terlewat).
Lokasi: `features/alerts/lib/constants.ts`.

## 8. Perubahan Prisma & Agent

- `prisma/schema.prisma`: model `Alert` tambah `notified Boolean @default(false)`.
- Setelah schema berubah: `bun run db:generate` lalu `bun run db:push` (MongoDB, tanpa migrate).
- `agent/src/db.ts`:
  - `insertAlert`: tambah `notified: false` di dokumen.
  - `resolveAlert`: set `{ $set: { status: "resolved", notified: false } }`.
  - `agent/test/*` update ekspektasi bila perlu.
- Redeploy agent: `bun run deploy:agent` (di luar implementasi ini; dicatat di plan sebagai
  langkah manual opsional).
- Catatan: model `Alert.type` adalah `String` — tidak ada migrasi untuk nilai `offline`/`online`.

## 9. Testing

- `features/alerts/lib/telegram.test.ts` — formatter menghasilkan teks yang diharapkan
  (triggered/resolved/offline/online/digest). `sendTelegramMessage` di-*stub*.
- `features/alerts/lib/run-jobs.test.ts` — deteksi offline: transisi active→offline→active,
  idempoten (tidak double-notif), alert yang belum notified dipilih & ditandai.
- Memakai pola fake Prisma / dependency injection (seperti `agent/test/` pakai fake DB).
- Gate: `bun run lint --write`, `bunx tsc --noEmit`, `bun test agent/` + `bun test features/alerts/`.
