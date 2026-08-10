import { redirect } from "next/navigation";
import { DashboardShell } from "@/features/server/components/dashboard-shell";
import { getServerTrpc } from "@/server/trpc/server";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const trpc = await getServerTrpc();
  let servers: Awaited<ReturnType<typeof trpc.server.list>> = [];
  try {
    servers = await trpc.server.list();
  } catch {
    redirect("/login");
  }
  return <DashboardShell servers={servers}>{children}</DashboardShell>;
}
