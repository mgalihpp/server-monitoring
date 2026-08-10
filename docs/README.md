# Dokumentasi VPSentinel

Dokumentasi teknis untuk aplikasi monitoring server **VPSentinel** (repo `server-monitoring`).

## Ringkasan

VPSentinel memantau VPS/server pengguna dengan cara:

1. **Agent Node.js** kecil berjalan sebagai daemon `systemd` di VPS, mengumpulkan metrik sistem (CPU, memori, disk, jaringan, proses, uptime, info OS, suhu) setiap 15 detik menggunakan `systeminformation`.
2. Metrik ditulis **langsung ke MongoDB Atlas** (tanpa gateway API).
3. Agent mengevaluasi ambang batas alert (dikonfigurasi per server) dan menghasilkan rollup 1 menit / 5 menit untuk hemat storage.
4. Web app (Next.js) yang akan menampilkan data tersebut — saat ini masih berupa shell auth + tRPC (dashboard berada di siklus pengembangan terpisah).

## Struktur dokumen

| Dokumen | Isi |
|---------|-----|
| [`architecture.md`](architecture.md) | Arsitektur keseluruhan: web app, agent, MongoDB, dan alur data. |
| [`agent.md`](agent.md) | Detail agent: modul, payload, lifecycle, deployment, operasional. |
| [`database.md`](database.md) | Skema Prisma, koleksi MongoDB, indeks TTL, dan retensi data. |
| [`../AGENTS.md`](../AGENTS.md) | Aturan untuk agentic AI workers (gates, konvensi, gotchas). |
| [`../README.md`](../README.md) | README utama repo. |
| [`superpowers/plans/2026-08-10-vps-agent-metrics-collection.md`](superpowers/plans/2026-08-10-vps-agent-metrics-collection.md) | Implementation plan agent (task-by-task). |
| [`superpowers/specs/2026-08-10-vps-agent-metrics-collection-design.md`](superpowers/specs/2026-08-10-vps-agent-metrics-collection-design.md) | Design spec agent (Bahasa Indonesia). |
| [`superpowers/plans/2026-08-10-auth-trpc-stack.md`](superpowers/plans/2026-08-10-auth-trpc-stack.md) | Implementation plan web stack (auth + tRPC). |
| [`superpowers/specs/2026-08-10-auth-trpc-stack-design.md`](superpowers/specs/2026-08-10-auth-trpc-stack-design.md) | Design spec web stack. |

## Quick reference

```bash
bun install                 # install deps (menjalankan prisma generate)
bun run dev                 # web app dev server
bun test agent/             # unit test agent (21 test)
bun run agent:build         # bundle agent -> dist/agent.js
bun run deploy:agent        # deploy agent ke VPS via SSH
bun run deploy:ttl          # buat/verifikasi indeks TTL MongoDB
bun run db:push             # sinkronkan schema Prisma -> MongoDB
```

> Detail lebih lanjut di [`agent.md`](agent.md) dan [`database.md`](database.md).
