"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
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
import { type RouterOutputs, trpc } from "@/lib/trpc/client";

type Me = RouterOutputs["me"];

export default function DashboardClient({ me }: { me: Me }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const meQuery = trpc.me.useQuery(undefined, { initialData: me });
  const health = trpc.health.useQuery();

  const handleSignOut = () => {
    startTransition(async () => {
      await authClient.signOut();
      toast.success("Signed out.");
      router.push("/login");
      router.refresh();
    });
  };

  return (
    <main className="flex flex-1 flex-col gap-6 p-6">
      <Card>
        <CardHeader>
          <CardTitle>Dashboard</CardTitle>
          <CardDescription>Signed in as {meQuery.data?.email}.</CardDescription>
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
