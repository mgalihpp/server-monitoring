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
