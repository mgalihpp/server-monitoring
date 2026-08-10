"use client";

import {
  Activity,
  BellRing,
  LayoutDashboard,
  LogOut,
  Server,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { authClient } from "@/features/auth/lib/auth-client";
import { ThemeToggle } from "@/features/server/components/theme-toggle";
import { type RouterOutputs, trpc } from "@/lib/trpc/client";

type ServerListItem = RouterOutputs["server"]["list"][number];

export function DashboardShell({
  servers,
  children,
}: {
  servers: ServerListItem[];
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();
  const serversQuery = trpc.server.list.useQuery(undefined, {
    initialData: servers,
    refetchInterval: 10_000,
  });

  const handleSignOut = () => {
    startTransition(async () => {
      await authClient.signOut();
      toast.success("Signed out.");
      router.push("/login");
      router.refresh();
    });
  };

  return (
    <SidebarProvider>
      <Sidebar variant="inset" className="border-r-0">
        <SidebarHeader className="px-3 pt-4">
          <Link
            href="/dashboard"
            className="group flex items-center gap-3 rounded-xl px-2 py-2"
          >
            <span className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-lg shadow-primary/20">
              <Activity className="size-5" />
            </span>
            <span className="min-w-0">
              <span className="block font-semibold tracking-tight">
                VPSentinel
              </span>
              <span className="block text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
                Operations console
              </span>
            </span>
          </Link>
        </SidebarHeader>
        <SidebarContent className="px-3">
          <div className="mb-2 mt-5 px-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            Workspace
          </div>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                isActive={pathname === "/dashboard"}
                className="h-10 rounded-xl"
              >
                <Link href="/dashboard">
                  <LayoutDashboard />
                  <span>Overview</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                isActive={pathname === "/alerts"}
                className="h-10 rounded-xl"
              >
                <Link href="/alerts">
                  <BellRing />
                  <span>Alerts</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
          <div className="mb-2 mt-7 flex items-center justify-between px-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            <span>Monitored servers</span>
            <span className="rounded-full bg-sidebar-accent px-2 py-0.5 text-[10px] tracking-normal">
              {serversQuery.data?.length ?? 0}
            </span>
          </div>
          <SidebarMenu>
            {serversQuery.data?.map((server) => (
              <SidebarMenuItem key={server.id}>
                <SidebarMenuButton
                  asChild
                  isActive={pathname === `/dashboard/${server.id}`}
                  className="h-11 rounded-xl"
                >
                  <Link href={`/dashboard/${server.id}`}>
                    <Server className="text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">
                      {server.name}
                    </span>
                    <span
                      className={`size-2 rounded-full ${server.status === "online" ? "bg-emerald-400" : server.status === "stale" ? "bg-amber-400" : "bg-zinc-400"}`}
                    />
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarContent>
        <SidebarFooter className="px-3 pb-4">
          <div className="mb-2 rounded-xl border border-sidebar-border bg-sidebar-accent/50 p-3 text-xs text-muted-foreground">
            <div className="mb-1 flex items-center gap-2 font-medium text-sidebar-foreground">
              <span className="size-1.5 animate-pulse rounded-full bg-emerald-400" />
              Agent network healthy
            </div>
            Heartbeats refresh every 10 seconds.
          </div>
          <Button
            variant="ghost"
            className="h-10 w-full justify-start rounded-xl text-muted-foreground"
            onClick={handleSignOut}
            disabled={isPending}
          >
            <LogOut className="mr-2 size-4" />
            {isPending ? "Signing out…" : "Sign out"}
          </Button>
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <SidebarInset className="bg-background">
        <header className="sticky top-0 z-10 flex h-14 items-center gap-3 border-b bg-background/85 px-4 backdrop-blur-xl md:px-8">
          <SidebarTrigger className="-ml-1" />
          <div className="h-4 w-px bg-border" />
          <span className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
            Live telemetry
          </span>
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        </header>
        <main className="relative flex flex-1 flex-col overflow-hidden px-4 py-6 md:px-8 md:py-8">
          <div className="pointer-events-none absolute -right-40 -top-40 size-[28rem] rounded-full bg-primary/5 blur-3xl" />
          <div className="relative mx-auto w-full max-w-[1440px]">
            {children}
          </div>
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
