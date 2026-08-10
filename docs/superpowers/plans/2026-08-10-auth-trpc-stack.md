# Auth + tRPC Stack Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Set up better-auth + Prisma 6 (MongoDB) + tRPC v11 + zod v4 in the server-monitoring app, mirroring the zyvo folder layout, with working sign-up / sign-in / protected dashboard demo pages.

**Architecture:** Root-level feature layout (`features/`, `server/`, `lib/`, `prisma/`). Better Auth owns sessions (email/password) backed by a Prisma MongoDB adapter; tRPC exposes `health` (public) and `me` (protected) procedures plus an `account` router; the React client connects via React Query + `httpBatchLink` + superjson; forms use react-hook-form + zodResolver.

**Tech Stack:** Next.js 16 · React 19 · bun · TypeScript (strict) · @prisma/client@6 + prisma@6 · better-auth@^1 · @trpc/*@^11 · @tanstack/react-query@5 · superjson · zod@^4 · react-hook-form + @hookform/resolvers · shadcn/ui (radix-vega)

## Global Constraints

- Package manager is **bun** (`bun.lock`). Install with `bun add`, never npm/yarn.
- Prisma provider is **mongodb** (URI already set as `DATABASE_URL` in `.env`). MongoDB has no migrations — use `bun run db:push`, never `prisma migrate`.
- Better-auth core models must use `String @id @map("_id")` (MongoDB requirement). Do NOT use `@db.ObjectId` on the auth models.
- TypeScript path alias `@/*` → repo root (already configured). Import tRPC/auth/prisma as `@/server/...`, `@/lib/...`, `@/features/...`.
- Biome formatting: 2-space indent, double quotes, semicolons, imports organized. Gate: `bun run lint` passes.
- Type gate: `bunx tsc --noEmit` passes with no errors.
- Do NOT modify the content of `app/page.tsx` (home page stays as-is).
- The `.env` file already contains `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` — do not overwrite it.
- Do not commit `prisma/` generated artifacts beyond what the plan creates; `.env` is gitignored already.

---

### Task 1: Install dependencies

**Files:**
- Modify: `package.json` (dependency lists only — added automatically by bun)

**Interfaces:**
- Consumes: nothing (fresh project baseline).
- Produces: installed packages available to all later tasks: `@prisma/client`, `prisma` (dev), `better-auth`, `@trpc/server`, `@trpc/client`, `@trpc/react-query`, `@tanstack/react-query`, `@tanstack/react-query-devtools`, `superjson`, `zod`, `server-only`, `react-hook-form`, `@hookform/resolvers`.

- [ ] **Step 1: Install runtime dependencies**

```bash
bun add @prisma/client@^6 better-auth @trpc/server@^11 @trpc/client@^11 @trpc/react-query@^11 @tanstack/react-query @tanstack/react-query-devtools superjson zod@^4 server-only react-hook-form @hookform/resolvers
```

- [ ] **Step 2: Install prisma CLI as a dev dependency**

```bash
bun add -d prisma@^6
```

- [ ] **Step 3: Verify installed versions**

Run: `bun pm ls | rg "(@prisma/client|prisma|better-auth|@trpc/server|zod|react-hook-form|@hookform/resolvers|superjson|@tanstack/react-query)"`
Expected: every package listed. Do NOT add `postinstall`/db scripts yet — the Prisma schema does not exist, and `bun install` would fail running `prisma generate`.

- [ ] **Step 4: Commit**

```bash
git add package.json bun.lock
git commit -m "chore: add better-auth, prisma, trpc, zod, react-hook-form deps"
```

---

### Task 2: Prisma schema + client + scripts

**Files:**
- Create: `prisma/schema.prisma`
- Create: `lib/db.ts`
- Modify: `package.json` (add `postinstall`, `db:push`, `db:studio`, `db:generate` scripts)

**Interfaces:**
- Consumes: `@prisma/client` + `prisma` from Task 1; `DATABASE_URL` in `.env`.
- Produces:
  - `prisma` — singleton `PrismaClient` export from `@/lib/db`, used by Task 3 (better-auth adapter) and Task 4 (tRPC context).
  - Prisma models `User`, `Session`, `Account`, `Verification` — consumed by the better-auth `prismaAdapter` in Task 3.

- [ ] **Step 1: Write `prisma/schema.prisma`**

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "mongodb"
  url      = env("DATABASE_URL")
}

// ==========================================================================
// Better Auth models
// Matches Better Auth's core schema (user, session, account, verification).
// Regenerate with: bunx @better-auth/cli generate
// ==========================================================================

model User {
  id            String    @id @map("_id")
  name          String
  email         String    @unique
  emailVerified Boolean   @default(false)
  image         String?
  createdAt     DateTime  @default(now())
  updatedAt     DateTime  @updatedAt
  sessions      Session[]
  accounts      Account[]

  @@map("user")
}

model Session {
  id        String   @id @map("_id")
  expiresAt DateTime
  token     String   @unique
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  ipAddress String?
  userAgent String?
  userId    String
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@map("session")
}

model Account {
  id                    String    @id @map("_id")
  accountId             String
  providerId            String
  userId                String
  user                  User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  accessToken           String?
  refreshToken          String?
  idToken               String?
  accessTokenExpiresAt  DateTime?
  refreshTokenExpiresAt DateTime?
  scope                 String?
  password              String?
  createdAt             DateTime  @default(now())
  updatedAt             DateTime  @updatedAt

  @@map("account")
}

model Verification {
  id         String   @id @map("_id")
  identifier String
  value      String
  expiresAt  DateTime
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt

  @@map("verification")
}
```

- [ ] **Step 2: Write `lib/db.ts`**

```ts
import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
```

- [ ] **Step 3: Add scripts to `package.json`**

Inside the `scripts` block, add:

```jsonc
{
  "postinstall": "prisma generate",
  "db:push": "prisma db push",
  "db:studio": "prisma studio",
  "db:generate": "prisma generate"
}
```

- [ ] **Step 4: Generate the Prisma client**

Run: `bun run db:generate`
Expected: `Generated Prisma Client ... in Xms`. This does not need a live database.

- [ ] **Step 5: Typecheck**

Run: `bunx tsc --noEmit`
Expected: exit 0. (Prisma types for `User`/`Session`/etc. are now resolvable.)

- [ ] **Step 6: Push the schema to MongoDB**

Run: `bun run db:push`
Expected: `The database is now in sync with your schema.` — requires the `DATABASE_URL` Atlas cluster to be reachable. If connection fails, verify credentials/network with `mongosh "<DATABASE_URL>" --eval "db.runCommand({ ping: 1 })"` and retry; do NOT change the schema to "fix" connectivity.

- [ ] **Step 7: Commit**

```bash
git add prisma/schema.prisma lib/db.ts package.json
git commit -m "feat: add prisma schema and client"
```

---

### Task 3: better-auth (server, client, route handler)

**Files:**
- Create: `features/auth/lib/auth.ts`
- Create: `features/auth/lib/auth-client.ts`
- Create: `app/api/auth/[...all]/route.ts`

**Interfaces:**
- Consumes: `prisma` from `@/lib/db` (Task 2); `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` from `.env`.
- Produces:
  - `auth` — `betterAuth` instance from `@/features/auth/lib/auth`, consumed by Task 4 (tRPC context + server caller) and the route handler in this task.
  - `Session` — `typeof auth.$Infer.Session` type export, used by `server/trpc/context.ts` typing in Task 4.
  - `authClient` + re-exported `signIn`, `signUp`, `signOut`, `useSession`, `getSession`, `changePassword` from `@/features/auth/lib/auth-client`, consumed by demo pages (Tasks 6-8).

- [ ] **Step 1: Write `features/auth/lib/auth.ts`**

```ts
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { prisma } from "@/lib/db";

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL,
  secret: process.env.BETTER_AUTH_SECRET,
  database: prismaAdapter(prisma, {
    provider: "mongodb",
  }),
  emailAndPassword: {
    enabled: true,
    // Email verification disabled for now; enable once an email provider is wired up.
    requireEmailVerification: false,
    minPasswordLength: 8,
  },
  // Must be the last plugin so it can set cookies from server actions.
  plugins: [nextCookies()],
});

export type Session = typeof auth.$Infer.Session;
```

- [ ] **Step 2: Write `features/auth/lib/auth-client.ts`**

```ts
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient();

export const {
  signIn,
  signUp,
  signOut,
  useSession,
  getSession,
  changePassword,
} = authClient;
```

- [ ] **Step 3: Write `app/api/auth/[...all]/route.ts`**

```ts
import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/features/auth/lib/auth";

export const { POST, GET } = toNextJsHandler(auth);
```

- [ ] **Step 4: Typecheck**

Run: `bunx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 5: Runtime smoke test**

Run: `bun run dev` (leave running), then in a second shell:

```bash
curl -s http://localhost:3000/api/auth/get-session
```

Expected: a JSON body containing `"session": null` (no `"status": 500`). Stop the dev server afterwards.

- [ ] **Step 6: Commit**

```bash
git add features/auth/lib/auth.ts features/auth/lib/auth-client.ts "app/api/auth/[...all]/route.ts"
git commit -m "feat: add better-auth server, client, and route handler"
```

---

### Task 4: tRPC server core + auth router + route handler

**Files:**
- Create: `server/trpc/trpc.ts`
- Create: `server/trpc/context.ts`
- Create: `server/trpc/routers/_app.ts`
- Create: `server/trpc/routers/auth-router.ts`
- Create: `app/api/trpc/[trpc]/route.ts`

**Interfaces:**
- Consumes: `auth` + `Session` from Task 3; `prisma` from Task 2.
- Produces:
  - `createTRPCRouter`, `createCallerFactory`, `publicProcedure`, `protectedProcedure` from `@/server/trpc/trpc` — used by all routers and by Task 5 (`server.ts`).
  - `createContext` + `Context` from `@/server/trpc/context` — used by the route handler here and by Task 5.
  - `appRouter` + `AppRouter` type from `@/server/trpc/routers/_app` — used by the route handler here, by Task 5 (`server.ts`, `lib/trpc/client.ts`), and by demo pages (Tasks 6-8).

- [ ] **Step 1: Write `server/trpc/trpc.ts`**

```ts
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { Context } from "@/server/trpc/context";

const t = initTRPC.context<Context>().create({
  transformer: superjson,
});

export const createTRPCRouter = t.router;
export const createCallerFactory = t.createCallerFactory;
export const publicProcedure = t.procedure;

export const protectedProcedure = t.procedure.use(function isAuthed(opts) {
  const { session } = opts.ctx;

  if (!session?.user) {
    throw new TRPCError({ code: "UNAUTHORIZED" });
  }

  return opts.next({
    ctx: {
      ...opts.ctx,
      session: { ...session, user: session.user },
    },
  });
});
```

- [ ] **Step 2: Write `server/trpc/context.ts`**

```ts
import type { FetchCreateContextFnOptions } from "@trpc/server/adapters/fetch";
import { auth } from "@/features/auth/lib/auth";
import { prisma } from "@/lib/db";

export async function createContext(opts: FetchCreateContextFnOptions) {
  const session = await auth.api.getSession({
    headers: opts.req.headers,
  });

  return {
    prisma,
    session,
    headers: opts.req.headers,
  };
}

export type Context = Awaited<ReturnType<typeof createContext>>;
```

- [ ] **Step 3: Write `server/trpc/routers/auth-router.ts`**

```ts
import { z } from "zod";
import { auth } from "@/features/auth/lib/auth";
import { createTRPCRouter, protectedProcedure } from "@/server/trpc/trpc";

export const authRouter = createTRPCRouter({
  /**
   * Sets a password for the current user. `setPassword` is server-only in
   * Better Auth, so it can't be called from the client directly.
   */
  setPassword: protectedProcedure
    .input(z.object({ newPassword: z.string().min(8) }))
    .mutation(({ ctx, input }) =>
      auth.api.setPassword({
        body: { newPassword: input.newPassword },
        headers: ctx.headers,
      }),
    ),
});
```

- [ ] **Step 4: Write `server/trpc/routers/_app.ts`**

```ts
import { authRouter } from "@/features/auth/server/auth-router";
import {
  createTRPCRouter,
  protectedProcedure,
  publicProcedure,
} from "@/server/trpc/trpc";

export const appRouter = createTRPCRouter({
  /** Health check — available without authentication. */
  health: publicProcedure.query(() => {
    return { status: "ok" as const, timestamp: Date.now() };
  }),

  /** Returns the currently authenticated user. Requires a valid session. */
  me: protectedProcedure.query(({ ctx }) => {
    return ctx.session.user;
  }),

  account: authRouter,
});

export type AppRouter = typeof appRouter;
```

- [ ] **Step 5: Write `app/api/trpc/[trpc]/route.ts`**

```ts
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { createContext } from "@/server/trpc/context";
import { appRouter } from "@/server/trpc/routers/_app";

const handler = (req: Request) =>
  fetchRequestHandler({
    endpoint: "/api/trpc",
    req,
    router: appRouter,
    createContext: (opts) => createContext(opts),
    onError:
      process.env.NODE_ENV === "development"
        ? ({ path, error }) => {
            console.error(
              `❌ tRPC failed on ${path ?? "<no-path>"}: ${error.message}`,
            );
          }
        : undefined,
  });

export { handler as GET, handler as POST };
```

- [ ] **Step 6: Typecheck**

Run: `bunx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 7: Runtime smoke test**

Run: `bun run dev` (leave running), then:

```bash
curl -s "http://localhost:3000/api/trpc/health?batch=1&input=%7B%220%22%3A%7B%22json%22%3Anull%7D%7D"
```

Expected: a JSON array whose first element has `result.data.json.status === "ok"`. Then verify the auth guard:

```bash
curl -s -o NUL -w "%{http_code}" "http://localhost:3000/api/trpc/me"
```

Expected: HTTP `401`. Stop the dev server afterwards.

- [ ] **Step 8: Commit**

```bash
git add server/trpc "app/api/trpc/[trpc]/route.ts"
git commit -m "feat: add trpc server core, routers, and fetch handler"
```

---

### Task 5: tRPC client, SSR caller, and root layout wiring

**Files:**
- Create: `lib/trpc/client.ts`
- Create: `lib/trpc/provider.tsx`
- Create: `server/trpc/server.ts`
- Modify: `app/layout.tsx`

**Interfaces:**
- Consumes: `AppRouter` type (Task 4); `createCallerFactory`, `appRouter` (Task 4); `auth`, `prisma` (Tasks 2-3).
- Produces:
  - `trpc` — typed client hook object from `@/lib/trpc/client`, plus `RouterInputs`/`RouterOutputs` types — used by demo pages (Tasks 6-8).
  - `TRPCProvider` from `@/lib/trpc/provider` — mounted in the root layout in this task.
  - `getServerTrpc` from `@/server/trpc/server` — used by the dashboard page (Task 8).

- [ ] **Step 1: Write `lib/trpc/client.ts`**

```ts
import { createTRPCReact } from "@trpc/react-query";
import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@/server/trpc/routers/_app";

export const trpc = createTRPCReact<AppRouter>();

export type RouterInputs = inferRouterInputs<AppRouter>;
export type RouterOutputs = inferRouterOutputs<AppRouter>;
```

- [ ] **Step 2: Write `lib/trpc/provider.tsx`**

```tsx
"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { httpBatchLink } from "@trpc/client";
import dynamic from "next/dynamic";
import { useState } from "react";
import superjson from "superjson";
import { trpc } from "@/lib/trpc/client";

// Dev-only: keep the devtools bundle out of production builds entirely.
const ReactQueryDevtools =
  process.env.NODE_ENV === "development"
    ? dynamic(
        () =>
          import("@tanstack/react-query-devtools").then(
            (m) => m.ReactQueryDevtools,
          ),
        { ssr: false },
      )
    : () => null;

function getBaseUrl() {
  if (typeof window !== "undefined") return "";
  if (process.env.BETTER_AUTH_URL) return process.env.BETTER_AUTH_URL;
  return `http://localhost:${process.env.PORT ?? 3000}`;
}

export function TRPCProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30 * 1000,
          },
        },
      }),
  );

  const [trpcClient] = useState(() =>
    trpc.createClient({
      links: [
        httpBatchLink({
          url: `${getBaseUrl()}/api/trpc`,
          transformer: superjson,
        }),
      ],
    }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <trpc.Provider client={trpcClient} queryClient={queryClient}>
        {children}
      </trpc.Provider>
      <ReactQueryDevtools initialIsOpen={false} />
    </QueryClientProvider>
  );
}
```

- [ ] **Step 3: Write `server/trpc/server.ts`**

```ts
import "server-only";

import { headers } from "next/headers";
import { auth } from "@/features/auth/lib/auth";
import { prisma } from "@/lib/db";
import { appRouter } from "@/server/trpc/routers/_app";
import { createCallerFactory } from "@/server/trpc/trpc";

const createCaller = createCallerFactory(appRouter);

/**
 * Server-side tRPC caller for use in React Server Components.
 *
 * Resolves the Better Auth session from the incoming request headers (same as
 * the HTTP context) so protected procedures work when called directly during
 * server rendering — no network round-trip. Use this to prefetch data and hand
 * it to client `useQuery` calls as `initialData`.
 */
export async function getServerTrpc() {
  const session = await auth.api.getSession({ headers: await headers() });

  return createCaller({
    prisma,
    session,
    headers: await headers(),
  });
}
```

- [ ] **Step 4: Modify `app/layout.tsx`**

Replace the whole file with:

```tsx
import type { Metadata } from "next";
import { Figtree, Geist, Geist_Mono } from "next/font/google";
import { ThemeProvider } from "next-themes";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";
import { cn } from "@/lib/utils";
import { TRPCProvider } from "@/lib/trpc/provider";

const figtree = Figtree({ subsets: ["latin"], variable: "--font-sans" });

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "VPSentinel",
  description: "Real-time VPS server monitoring",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={cn(
        "h-full",
        "antialiased",
        geistSans.variable,
        geistMono.variable,
        "font-sans",
        figtree.variable,
      )}
    >
      <body className="min-h-full flex flex-col">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <TRPCProvider>{children}</TRPCProvider>
          <Toaster richColors />
        </ThemeProvider>
      </body>
    </html>
  );
}
```

- [ ] **Step 5: Typecheck**

Run: `bunx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 6: Runtime smoke test**

Run: `bun run dev`. Expected: no errors; `http://localhost:3000` still renders the existing home page (now wrapped in providers). Stop the dev server.

- [ ] **Step 7: Commit**

```bash
git add lib/trpc server/trpc/server.ts app/layout.tsx
git commit -m "feat: add trpc client provider and wire root layout"
```

---

### Task 6: zod schemas + sign-up page

**Files:**
- Create: `features/auth/schemas/sign-in.ts`
- Create: `features/auth/schemas/sign-up.ts`
- Create: `app/(auth)/signup/page.tsx`

**Interfaces:**
- Consumes: `authClient` + `signUp` from `@/features/auth/lib/auth-client` (Task 3); shadcn `Card`, `Field`, `Input`, `Button`; `sonner` `toast`.
- Produces:
  - `signInSchema` + `SignInValues` from `@/features/auth/schemas/sign-in` — used by the login page (Task 7).
  - `signUpSchema` + `SignUpValues` from `@/features/auth/schemas/sign-up` — used by this page and as the pattern for Task 7.

- [ ] **Step 1: Write `features/auth/schemas/sign-in.ts`**

```ts
import { z } from "zod";

export const signInSchema = z.object({
  email: z.email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

export type SignInValues = z.infer<typeof signInSchema>;
```

- [ ] **Step 2: Write `features/auth/schemas/sign-up.ts`**

```ts
import { z } from "zod";

export const signUpSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required"),
    email: z.email("Enter a valid email address"),
    password: z.string().min(8, "Password must be at least 8 characters"),
    confirmPassword: z.string().min(1, "Confirm your password"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export type SignUpValues = z.infer<typeof signUpSchema>;
```

- [ ] **Step 3: Write `app/(auth)/signup/page.tsx`**

```tsx
"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Field,
  FieldContent,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { authClient } from "@/features/auth/lib/auth-client";
import {
  signUpSchema,
  type SignUpValues,
} from "@/features/auth/schemas/sign-up";

export default function SignUpPage() {
  const router = useRouter();
  const [isPending, setIsPending] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<SignUpValues>({
    resolver: zodResolver(signUpSchema),
  });

  const onSubmit = handleSubmit(async (values) => {
    setIsPending(true);
    const { error } = await authClient.signUp.email({
      name: values.name,
      email: values.email,
      password: values.password,
    });
    setIsPending(false);

    if (error) {
      toast.error(error.message ?? "Unable to create your account.");
      return;
    }

    toast.success("Account created — welcome!");
    router.push("/dashboard");
    router.refresh();
  });

  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Create your account</CardTitle>
          <CardDescription>
            Start monitoring your VPS in minutes.
          </CardDescription>
        </CardHeader>
        <form onSubmit={onSubmit}>
          <CardContent className="flex flex-col gap-4">
            <Field>
              <FieldLabel htmlFor="name">Name</FieldLabel>
              <FieldContent>
                <Input
                  id="name"
                  type="text"
                  autoComplete="name"
                  placeholder="Andi"
                  {...register("name")}
                />
                <FieldError
                  errors={errors.name ? [errors.name] : undefined}
                />
              </FieldContent>
            </Field>
            <Field>
              <FieldLabel htmlFor="email">Email</FieldLabel>
              <FieldContent>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder="andi@example.com"
                  {...register("email")}
                />
                <FieldError
                  errors={errors.email ? [errors.email] : undefined}
                />
              </FieldContent>
            </Field>
            <Field>
              <FieldLabel htmlFor="password">Password</FieldLabel>
              <FieldContent>
                <Input
                  id="password"
                  type="password"
                  autoComplete="new-password"
                  placeholder="At least 8 characters"
                  {...register("password")}
                />
                <FieldError
                  errors={errors.password ? [errors.password] : undefined}
                />
              </FieldContent>
            </Field>
            <Field>
              <FieldLabel htmlFor="confirmPassword">
                Confirm password
              </FieldLabel>
              <FieldContent>
                <Input
                  id="confirmPassword"
                  type="password"
                  autoComplete="new-password"
                  placeholder="Repeat your password"
                  {...register("confirmPassword")}
                />
                <FieldError
                  errors={
                    errors.confirmPassword
                      ? [errors.confirmPassword]
                      : undefined
                  }
                />
              </FieldContent>
            </Field>
          </CardContent>
          <CardFooter className="flex flex-col gap-4">
            <Button type="submit" className="w-full" disabled={isPending}>
              {isPending ? "Creating account…" : "Sign up"}
            </Button>
            <p className="text-center text-sm text-muted-foreground">
              Already have an account?{" "}
              <Link
                href="/login"
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                Sign in
              </Link>
            </p>
          </CardFooter>
        </form>
      </Card>
    </main>
  );
}
```

- [ ] **Step 4: Typecheck**

Run: `bunx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 5: Runtime smoke test**

Run: `bun run dev`, open `http://localhost:3000/signup`. Expected: form renders with inline zod errors when submitting empty / mismatched passwords; valid submission shows a success toast and redirects to `/dashboard` (page may be empty until Task 8 — that's fine). Stop the dev server.

- [ ] **Step 6: Commit**

```bash
git add features/auth/schemas "app/(auth)/signup/page.tsx"
git commit -m "feat: add zod schemas and sign-up page"
```

---

### Task 7: Sign-in page

**Files:**
- Create: `app/(auth)/login/page.tsx`

**Interfaces:**
- Consumes: `signInSchema`/`SignInValues` from Task 6; `authClient.signIn` from Task 3.
- Produces: the `/login` route used as the redirect target by the dashboard (Task 8) and by the sign-up page's footer link (Task 6).

- [ ] **Step 1: Write `app/(auth)/login/page.tsx`**

```tsx
"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Field,
  FieldContent,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { authClient } from "@/features/auth/lib/auth-client";
import {
  signInSchema,
  type SignInValues,
} from "@/features/auth/schemas/sign-in";

export default function LoginPage() {
  const router = useRouter();
  const [isPending, setIsPending] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<SignInValues>({
    resolver: zodResolver(signInSchema),
  });

  const onSubmit = handleSubmit(async (values) => {
    setIsPending(true);
    const { error } = await authClient.signIn.email({
      email: values.email,
      password: values.password,
    });
    setIsPending(false);

    if (error) {
      toast.error(error.message ?? "Unable to sign in.");
      return;
    }

    toast.success("Welcome back!");
    router.push("/dashboard");
    router.refresh();
  });

  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Welcome back</CardTitle>
          <CardDescription>Sign in to your VPSentinel account.</CardDescription>
        </CardHeader>
        <form onSubmit={onSubmit}>
          <CardContent className="flex flex-col gap-4">
            <Field>
              <FieldLabel htmlFor="email">Email</FieldLabel>
              <FieldContent>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder="andi@example.com"
                  {...register("email")}
                />
                <FieldError
                  errors={errors.email ? [errors.email] : undefined}
                />
              </FieldContent>
            </Field>
            <Field>
              <FieldLabel htmlFor="password">Password</FieldLabel>
              <FieldContent>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Your password"
                  {...register("password")}
                />
                <FieldError
                  errors={errors.password ? [errors.password] : undefined}
                />
              </FieldContent>
            </Field>
          </CardContent>
          <CardFooter className="flex flex-col gap-4">
            <Button type="submit" className="w-full" disabled={isPending}>
              {isPending ? "Signing in…" : "Sign in"}
            </Button>
            <p className="text-center text-sm text-muted-foreground">
              Don&apos;t have an account?{" "}
              <Link
                href="/signup"
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                Create one
              </Link>
            </p>
          </CardFooter>
        </form>
      </Card>
    </main>
  );
}
```

- [ ] **Step 2: Typecheck**

Run: `bunx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 3: Runtime smoke test**

Run: `bun run dev`, open `http://localhost:3000/login`. Expected: invalid credentials show an error toast and stay on the page; valid credentials redirect to `/dashboard`. Stop the dev server.

- [ ] **Step 4: Commit**

```bash
git add "app/(auth)/login/page.tsx"
git commit -m "feat: add sign-in page"
```

---

### Task 8: Protected dashboard

**Files:**
- Create: `app/dashboard/page.tsx`
- Create: `app/dashboard/dashboard-client.tsx`

**Interfaces:**
- Consumes: `getServerTrpc` from Task 5; `trpc` + `RouterOutputs` from Task 5; `authClient.signOut` from Task 3; `AppRouter` return types from Task 4.
- Produces: the `/dashboard` route — the redirect target for Tasks 6-7; verifies end-to-end auth + tRPC.

- [ ] **Step 1: Write `app/dashboard/page.tsx`**

```tsx
import { redirect } from "next/navigation";
import { getServerTrpc } from "@/server/trpc/server";
import DashboardClient from "./dashboard-client";

export default async function DashboardPage() {
  const trpc = await getServerTrpc();

  let me: Awaited<ReturnType<typeof trpc.me>> | undefined;
  try {
    me = await trpc.me();
  } catch {
    redirect("/login");
  }

  return <DashboardClient me={me} />;
}
```

- [ ] **Step 2: Write `app/dashboard/dashboard-client.tsx`**

```tsx
"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { authClient } from "@/features/auth/lib/auth-client";
import { trpc, type RouterOutputs } from "@/lib/trpc/client";

type Me = RouterOutputs["me"];

export default function DashboardClient({ me }: { me: Me }) {
  const router = useRouter();
  const [isPending, setIsPending] = useState(false);

  const meQuery = trpc.me.useQuery(undefined, { initialData: me });
  const health = trpc.health.useQuery();

  const handleSignOut = async () => {
    setIsPending(true);
    await authClient.signOut();
    setIsPending(false);
    toast.success("Signed out.");
    router.push("/login");
    router.refresh();
  };

  return (
    <main className="flex flex-1 flex-col gap-6 p-6">
      <Card>
        <CardHeader>
          <CardTitle>Dashboard</CardTitle>
          <CardDescription>
            Signed in as {meQuery.data?.email}.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          <p>Name: {meQuery.data?.name}</p>
          <p>
            API health:{" "}
            {health.data
              ? `${health.data.status} (${new Date(
                  health.data.timestamp,
                ).toLocaleTimeString()})`
              : "checking…"}
          </p>
        </CardContent>
      </Card>
      <div>
        <Button variant="outline" onClick={handleSignOut} disabled={isPending}>
          {isPending ? "Signing out…" : "Sign out"}
        </Button>
      </div>
    </main>
  );
}
```

- [ ] **Step 3: Typecheck + lint**

Run: `bunx tsc --noEmit` then `bun run lint`
Expected: both exit 0.

- [ ] **Step 4: Full end-to-end verification**

Run: `bun run dev`. Verify all of:

1. `curl -s http://localhost:3000/api/auth/get-session` → `"session": null` when logged out.
2. Visit `/dashboard` logged out → redirects to `/login`.
3. Sign up at `/signup` → redirected to `/dashboard`; page shows the signed-in email + `API health: ok`.
4. Reload `/dashboard` → still authed (cookie persisted); `trpc.me` resolves from the SSR caller without a network round-trip for initial data.
5. Sign out → redirect to `/login`; `curl -s http://localhost:3000/api/auth/get-session` → `"session": null`.
6. Log in again at `/login` with the created credentials → dashboard renders again.

Stop the dev server afterwards.

- [ ] **Step 5: Commit**

```bash
git add app/dashboard
git commit -m "feat: add protected dashboard page"
```

---

## Self-Review Notes

- Spec §4 (deps/scripts) → Task 1 + Task 2 Step 3.
- Spec §6 (schema) → Task 2 Step 1.
- Spec §7 (better-auth) → Task 3.
- Spec §8 (tRPC core) → Task 4 + Task 5 Steps 1-3.
- Spec §5 (layout + api handlers) → Task 3 Step 3, Task 4 Step 5, Task 5 Step 4.
- Spec §9.1 (signup) → Task 6. §9.2 (login) → Task 7. §9.3 (dashboard) → Task 8.
- Spec §10 (env vars) → no work needed; `.env` already contains all three values.
- Spec §11 (acceptance criteria) → mapped to the runtime smoke tests in Tasks 3, 4, 6, 7, 8.
