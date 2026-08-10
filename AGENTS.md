<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# VPSentinel (server-monitoring)

Next.js 16 App Router + React 19 monitoring app. Auth + tRPC + Prisma (MongoDB) stack. A Node.js agent (`agent/`) runs as a `systemd` daemon on the user's VPS, collecting system metrics every 15s and writing them directly to MongoDB Atlas.

## Docs

- `docs/architecture.md` — overall architecture (web app + agent + MongoDB).
- `docs/agent.md` — agent modules, config, payload, deployment, ops, gotchas.
- `docs/database.md` — collections, TTL indexes, retentions, example docs.
- `docs/superpowers/specs/` + `docs/superpowers/plans/` — design specs & implementation plans.

## Commands

- Package manager is **bun** only (`bun.lock`). Never npm/yarn; install with `bun add`.
- **After writing/editing any code, ALWAYS run both gates:**
  - `bun run lint --write` — biome check with auto-fix (formats + organizes imports)
  - `bunx tsc --noEmit` — typecheck (no `tsc` npm script exists; use `bunx`)
- Tests: `bun test agent/` — bun's built-in runner (bun:test), only for `agent/`. Test files need `/// <reference types="bun-types" />`.
- Other scripts: `bun run dev`, `bun run build`, `bun run db:push`, `bun run db:generate`, `bun run db:studio`, `bun run agent:build`.
- Agent deploy/ops: `bun run deploy:agent`, `bun run deploy:ttl` — these use **`tsx` + node**, NOT bun (see gotchas).

## Stack layout

- Path alias `@/*` → repo root (tsconfig).
- **better-auth** (email/password, Prisma adapter): server `features/auth/lib/auth.ts`, client `features/auth/lib/auth-client.ts`, zod schemas `features/auth/schemas/`. Session owned by better-auth, resolved from request headers in tRPC context.
- **tRPC v11** + superjson + React Query v5:
  - Server core: `server/trpc/trpc.ts` (init, `publicProcedure`/`protectedProcedure`), `server/trpc/context.ts`, routers in `server/trpc/routers/` (`_app.ts` = `appRouter`), and `server/trpc/server.ts` = `getServerTrpc()` SSR caller for RSC prefetch.
  - Client: `lib/trpc/client.ts` (`trpc` hooks + `RouterInputs`/`RouterOutputs`) and `lib/trpc/provider.tsx` (provider mounted in root `app/layout.tsx`, `httpBatchLink` + superjson).
- DB singleton: `lib/db.ts`. Better-auth models in `prisma/schema.prisma`.
- Forms: react-hook-form with `Controller` (controlled inputs) + `useTransition` for pending state — this is the established pattern; do not use `register`/`useState`.
- Icons: `lucide-react` (shadcn `iconLibrary`).

## Prisma + MongoDB gotchas

- Provider is `mongodb` — there are **no migrations**; use `bun run db:push`, never `prisma migrate`.
- Better-auth core models (`User`/`Session`/`Account`/`Verification`) must use `String @id @map("_id")`. Do NOT use `@db.ObjectId` on auth models.
- `postinstall` runs `prisma generate` — a missing/invalid schema breaks `bun install`.
- After a schema change: `bun run db:generate` then `bun run db:push`.

## Agent gotchas (see `docs/agent.md`)

- Deploy/utility scripts (`scripts/deploy-agent.ts`, `scripts/setup-ttl.ts`) MUST run under **`tsx --env-file=.env`** (node), NOT bun: the `mongodb` driver (`bson`) uses `node:v8` APIs Bun doesn't implement (`NotImplementedError`).
- Because package.json is CJS for tsx, **no top-level await** in `scripts/*.ts` — wrap in `async function main()`.
- `tsx` doesn't auto-load `.env` — always pass `--env-file=.env`.
- TTL indexes in `scripts/setup-ttl.ts` use **explicit names** (`ttl_metric_ts`, `ttl_rollup_1m`, `ttl_rollup_5m`) — two partial indexes on `startAt` otherwise collide on auto-name `startAt_1`.
- systemd unit file is uploaded via SFTP, not `printf` (printf leaves literal `\n` → `Invalid section header`).
- Agent tests run under bun (`bun test agent/`); web has no tests.
- `systeminformation.time()` is synchronous (not a Promise); the module has no default export.
- `cpu-features` (ssh2 optional native dep) fails to build on Windows — harmless, ssh2 falls back to JS crypto.

## Env

- `.env` is gitignored and already contains `DATABASE_URL` (Atlas MongoDB), `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, plus `VPS_*`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`. Do not overwrite it or commit secrets.
- Deploy requires `VPS_*` + `ADMIN_EMAIL`; `ADMIN_EMAIL` must match an existing registered user.

## Style

- Biome config in `biome.json`: 2-space indent, double quotes, `organizeImports: "on"`. `components/ui/` is excluded from lint — shadcn-generated; add components via `shadcn` CLI, don't hand-edit them.
- zod v4 top-level APIs (`z.email()`, not deprecated `z.string().email()`).
