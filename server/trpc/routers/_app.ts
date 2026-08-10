import { alertsRouter } from "@/server/trpc/routers/alerts-router";
import { authRouter } from "@/server/trpc/routers/auth-router";
import { metricsRouter } from "@/server/trpc/routers/metrics-router";
import { pm2Router } from "@/server/trpc/routers/pm2-router";
import { serverRouter } from "@/server/trpc/routers/server-router";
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
  alerts: alertsRouter,
  server: serverRouter,
  metrics: metricsRouter,
  pm2: pm2Router,
});

export type AppRouter = typeof appRouter;
