# Design: Auth + tRPC Stack Setup (better-auth · Prisma 6 · tRPC · zod)

> **Versi:** 1.0 · **Status:** Approved · **Tanggal:** 2026-08-10
> Reference structure: https://github.com/mgalihpp/zyvo

---

## 1. Overview

Set up the backend stack for the **server-monitoring (VPSentinel)** app: authentication
(better-auth), database (Prisma 6 + MongoDB), type-safe API (tRPC v11 + superjson),
and validation (zod v4), following the exact folder layout used in the zyvo repo.
Deliverable includes working demo pages (sign-up, sign-in, protected dashboard).

## 2. Goals

- Provide better-auth with email/password auth backed by Prisma + MongoDB.
- Wire a tRPC server with public + protected procedures and a React Query client provider.
- Use zod (v4) for runtime validation, react-hook-form + `zodResolver` in forms.
- Mirror zyvo's root-level folder layout (`app/`, `lib/`, `server/`, `features/`, `prisma/`).
- Demo pages that exercise the whole stack end-to-end.

## 3. Non-Goals (out of scope)

- Domain models from the PRD (`Server`, `Metric`, `AlertSetting`) — added later.
- Email verification / email provider, social login (Google), admin plugin.
- Deployment configuration (Vercel, MongoDB Atlas provisioning).
- Tests for the demo UI.
- Any existing page redesign — the current home page stays untouched.

## 4. Dependencies & Scripts

### 4.1 Runtime dependencies (added via `bun add`)
- `@prisma/client@^6`
- `better-auth` (latest ^1.x)
- `@trpc/server@^11`, `@trpc/client@^11`, `@trpc/react-query@^11`
- `@tanstack/react-query`, `@tanstack/react-query-devtools`
- `superjson`
- `zod@^4`
- `server-only`
- `react-hook-form` (latest), `@hookform/resolvers` (latest)

### 4.2 Dev dependencies
- `prisma@^6`

### 4.3 package.json scripts
```jsonc
{
  "postinstall": "prisma generate",
  "db:push": "prisma db push",
  "db:studio": "prisma studio",
  "db:generate": "prisma generate"
}
```

## 5. Folder Layout (faithful zyvo mirror)

```
prisma/schema.prisma
lib/db.ts                         # Prisma singleton (globalForPrisma)
lib/trpc/client.ts                # createTRPCReact<AppRouter> + RouterInputs/Outputs
lib/trpc/provider.tsx             # TRPCProvider (React Query + httpBatchLink + superjson)
server/trpc/trpc.ts               # initTRPC, createTRPCRouter, publicProcedure, protectedProcedure
server/trpc/context.ts            # createContext: better-auth session + prisma + headers
server/trpc/server.ts             # getServerTrpc() SSR caller (`import "server-only"`)
server/trpc/routers/_app.ts       # appRouter: health (public), me (protected), auth router
features/auth/lib/auth.ts         # betterAuth instance
features/auth/lib/auth-client.ts  # createAuthClient + destructured methods
features/auth/server/auth-router.ts  # authRouter (setPassword mutation)
features/auth/schemas/sign-in.ts  # zod schema for sign-in form
features/auth/schemas/sign-up.ts  # zod schema for sign-up form
app/api/trpc/[trpc]/route.ts      # tRPC fetch handler (GET + POST)
app/api/auth/[...all]/route.ts    # better-auth handler
app/layout.tsx                    # wrap children in <TRPCProvider>
app/(auth)/login/page.tsx         # demo sign-in form
app/(auth)/signup/page.tsx        # demo sign-up form
app/dashboard/page.tsx            # protected demo page
```

## 6. Prisma Schema (MongoDB)

- Datasource: `provider = "mongodb"`, `url = env("DATABASE_URL")`.
- Generator: `provider = "prisma-client-js"`. No preview features required.
- Better-auth core models (`User`, `Session`, `Account`, `Verification`) copied from
  zyvo: id fields use `String @id @map("_id")`, relations with `onDelete: Cascade`,
  mapped table names `user`, `session`, `account`, `verification`.

## 7. better-auth Configuration

`features/auth/lib/auth.ts`:
- `baseURL: process.env.BETTER_AUTH_URL`
- `secret: process.env.BETTER_AUTH_SECRET`
- `database: prismaAdapter(prisma, { provider: "mongodb" })`
- `emailAndPassword: { enabled: true, requireEmailVerification: false, minPasswordLength: 8 }`
- `plugins: [nextCookies()]` (must be last)
- No social providers.

`features/auth/lib/auth-client.ts`:
- `createAuthClient()` with no baseURL (same-origin).
- Re-export `signIn`, `signUp`, `signOut`, `useSession`, `getSession`, `changePassword`.

Route handler `app/api/auth/[...all]/route.ts`:
- `import { toNextJsHandler } from "better-auth/next-js"` → `{ POST, GET }`.

## 8. tRPC Core

- `server/trpc/trpc.ts` — `initTRPC.context<Context>()`, transformer `superjson`,
  exports `createTRPCRouter`, `createCallerFactory`, `publicProcedure`,
  and `protectedProcedure` (throws `TRPCError` UNAUTHORIZED when no session).
- `server/trpc/context.ts` — `createContext(opts)` resolves session via
  `auth.api.getSession({ headers: opts.req.headers })`, returns `{ prisma, session, headers }`.
- `server/trpc/server.ts` — `getServerTrpc()` for RSC: resolves session from
  `await headers()`, returns caller.
- `server/trpc/routers/_app.ts`:
  - `health: publicProcedure.query(...)` → `{ status: "ok", timestamp }`
  - `me: protectedProcedure.query(...)` → `ctx.session.user`
  - `account: authRouter`
- `server/trpc/routers/auth-router.ts`:
  - `setPassword: protectedProcedure.input(z.object({ newPassword: z.string().min(8) }))`
    → `auth.api.setPassword({ body, headers: ctx.headers })`
- `lib/trpc/client.ts` — `createTRPCReact<AppRouter>()`, exports `RouterInputs`, `RouterOutputs`.
- `lib/trpc/provider.tsx` — client component; QueryClient (`staleTime: 30s`), `httpBatchLink`
  pointing at `/api/trpc` with superjson transformer; dev-only React Query devtools.
- `app/api/trpc/[trpc]/route.ts` — `fetchRequestHandler` with dev-only `onError` logging.

## 9. Demo Pages

All forms use **react-hook-form + `@hookform/resolvers/zod`** with zod schemas defined in
`features/auth/schemas/`.

### 9.1 `/signup`
- Fields: `name`, `email`, `password`, `confirmPassword`.
- Schema (`sign-up.ts`): email format, `password` min 8, `confirmPassword` matches
  (via `.refine`/`superRefine`).
- On submit: `authClient.signUp.email({ name, email, password })`; on success → redirect to `/dashboard`;
  on error → `sonner` toast.

### 9.2 `/login`
- Fields: `email`, `password`.
- Schema (`sign-in.ts`): email format + non-empty password.
- On submit: `authClient.signIn.email(...)`; success → `/dashboard`; error → toast.

### 9.3 `/dashboard`
- Server component shell that calls `getServerTrpc()` and requires a session
  (redirect to `/login` if unauthenticated).
- Renders client component that calls `trpc.me.useQuery()` + `trpc.health.useQuery()`
  and a sign-out button (`authClient.signOut` → redirect to `/login`).
- Displays the current user's email/name and the health check result.

## 10. Environment Variables (`.env`)

```
DATABASE_URL=mongodb://...   # MongoDB Atlas / local URI
BETTER_AUTH_SECRET=<random 32+ char secret>
BETTER_AUTH_URL=http://localhost:3000
```

## 11. Acceptance Criteria

1. `bun install` completes; `postinstall` runs `prisma generate` successfully.
2. `prisma db push` succeeds against a MongoDB instance (verified against local/Atlas URI in `.env`).
3. `bun run lint` (biome) and `tsc --noEmit` pass.
4. `bun run dev` boots; the better-auth handler at `/api/auth/*` responds without 500s (verified via a known auth path, e.g. an invalid-token session fetch); `/api/trpc/health` returns ok.
5. `/signup` creates a user in MongoDB; `/login` signs in; cookies set.
6. `/dashboard` shows the signed-in user from `trpc.me`; unauthenticated visits redirect to `/login`.
7. `setPassword` mutation rejects a password shorter than 8 chars (zod) and updates the user's password when valid.
8. Zod field errors render inline in sign-up/login forms.

## 12. Risks & Notes

- **MongoDB + Prisma** has no schema migrations — schema drift is managed via
  `prisma db push`. Acceptable for now (matches zyvo).
- **better-auth vs Prisma version drift** — both are pinned to recent majors;
  re-run `bunx @better-auth/cli generate` if the auth schema needs refreshing.
- **Next.js 16** — `nextCookies()` and `toNextJsHandler` are the supported integration
  points; verify no breaking changes against installed better-auth version during implementation.
