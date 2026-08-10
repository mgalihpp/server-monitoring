<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# VPSentinel (server-monitoring)

Next.js 16 App Router + React 19 monitoring app. Auth + tRPC + Prisma (MongoDB) stack.

## Commands

- Package manager is **bun** only (`bun.lock`). Never npm/yarn; install with `bun add`.
- **After writing/editing any code, ALWAYS run both gates:**
  - `bun run lint --write` — biome check with auto-fix (formats + organizes imports)
  - `bunx tsc --noEmit` — typecheck (no `tsc` npm script exists; use `bunx`)
- Other scripts: `bun run dev`, `bun run build`, `bun run db:push`, `bun run db:generate`, `bun run db:studio`.
- No test suite exists.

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

## Env

- `.env` is gitignored and already contains `DATABASE_URL` (Atlas MongoDB), `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`. Do not overwrite it or commit secrets.

## Style

- Biome config in `biome.json`: 2-space indent, double quotes, `organizeImports: "on"`. `components/ui/` is excluded from lint — shadcn-generated; add components via `shadcn` CLI, don't hand-edit them.
- zod v4 top-level APIs (`z.email()`, not deprecated `z.string().email()`).
