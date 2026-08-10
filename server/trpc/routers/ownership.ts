import type { PrismaClient } from "@prisma/client";
import { TRPCError } from "@trpc/server";

type OwnershipCtx = {
  prisma: PrismaClient;
  session: { user: { id: string } };
};

export async function requireOwnedServer(ctx: OwnershipCtx, serverId: string) {
  const server = await ctx.prisma.server.findFirst({
    where: { id: serverId, userId: ctx.session.user.id },
  });
  if (!server) throw new TRPCError({ code: "NOT_FOUND" });
  return server;
}
