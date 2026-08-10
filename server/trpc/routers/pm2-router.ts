import { z } from "zod";
import { createTRPCRouter, protectedProcedure } from "@/server/trpc/trpc";
import { requireOwnedServer } from "./ownership";

const serverInput = z.object({ serverId: z.string().min(1) });

export const pm2Router = createTRPCRouter({
  processes: protectedProcedure
    .input(serverInput)
    .query(async ({ ctx, input }) => {
      await requireOwnedServer(ctx, input.serverId);
      return ctx.prisma.pm2Process.findMany({
        where: { serverId: input.serverId },
        orderBy: { pmId: "asc" },
      });
    }),

  apps: protectedProcedure.input(serverInput).query(async ({ ctx, input }) => {
    await requireOwnedServer(ctx, input.serverId);
    const rows = await ctx.prisma.pm2Process.findMany({
      where: { serverId: input.serverId },
      select: { app: true },
      distinct: ["app"],
      orderBy: { app: "asc" },
    });
    return rows.map((row) => row.app);
  }),

  logs: protectedProcedure
    .input(
      z.object({
        serverId: z.string().min(1),
        app: z.string().min(1).optional(),
        stream: z.enum(["out", "err"]).optional(),
        limit: z.number().int().min(1).max(200).default(200),
        cursor: z.string().datetime().optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      await requireOwnedServer(ctx, input.serverId);
      const rows = await ctx.prisma.pm2Log.findMany({
        where: {
          serverId: input.serverId,
          ...(input.app ? { app: input.app } : {}),
          ...(input.stream ? { stream: input.stream } : {}),
          ...(input.cursor ? { ts: { lt: new Date(input.cursor) } } : {}),
        },
        orderBy: { ts: "desc" },
        take: input.limit + 1,
      });
      const hasMore = rows.length > input.limit;
      const items = hasMore ? rows.slice(0, input.limit) : rows;
      return {
        items,
        nextCursor: hasMore ? (items.at(-1)?.ts.toISOString() ?? null) : null,
      };
    }),
});
