import { authRouter } from "@/server/trpc/routers/auth-router";
import { metricsRouter } from "@/server/trpc/routers/metrics-router";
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
  server: serverRouter,
  metrics: metricsRouter,
});

export type AppRouter = typeof appRouter;
