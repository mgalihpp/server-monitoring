"use client";

import {
  ArrowDownToLine,
  ChevronUp,
  CircleAlert,
  FileText,
  Loader2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { oldestFirst } from "@/features/pm2/lib/log-order";
import {
  getBottomScrollTop,
  isAwayFromBottom,
} from "@/features/pm2/lib/log-scroll";
import type { RouterOutputs } from "@/lib/trpc/client";
import { trpc } from "@/lib/trpc/client";

type Logs = RouterOutputs["pm2"]["logs"];

export function Pm2LogViewer({
  serverId,
  input,
  liveData,
}: {
  serverId: string;
  input: { app?: string; stream?: "out" | "err" };
  liveData: Logs;
}) {
  const [pages, setPages] = useState<Logs[]>([liveData]);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(
    liveData.nextCursor,
  );
  const [requestedCursor, setRequestedCursor] = useState<string | null>(null);
  const logViewportRef = useRef<HTMLDivElement>(null);
  const olderQuery = trpc.pm2.logs.useQuery(
    { serverId, ...input, limit: 200, cursor: requestedCursor ?? undefined },
    { enabled: requestedCursor !== null, refetchInterval: false },
  );

  useEffect(() => {
    setPages((current) => {
      if (current.length > 1) return [liveData, ...current.slice(1)];
      setNextCursor(liveData.nextCursor);
      return [liveData];
    });
  }, [liveData]);

  useEffect(() => {
    const viewport = logViewportRef.current;
    if (viewport) {
      viewport.scrollTop = getBottomScrollTop(
        viewport.scrollHeight,
        viewport.clientHeight,
      );
    }
  }, []);

  useEffect(() => {
    if (!requestedCursor || !olderQuery.data) return;
    const firstTimestamp = olderQuery.data.items[0]?.ts.toISOString();
    setPages((current) => {
      if (
        current.some(
          (page) => page.items[0]?.ts.toISOString() === firstTimestamp,
        )
      )
        return current;
      return [...current, olderQuery.data];
    });
    setNextCursor(olderQuery.data.nextCursor);
    setRequestedCursor(null);
  }, [olderQuery.data, requestedCursor]);

  const items = oldestFirst(pages.map((page) => page.items));

  return (
    <Card className="overflow-hidden rounded-2xl border-border/70 bg-[#101615] text-zinc-100 shadow-xl shadow-emerald-950/10 dark:bg-[#0b100f]">
      <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.03] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <FileText className="size-4 text-emerald-300" />
          <span className="font-mono text-xs text-zinc-300">pm2 logs</span>
          <span className="rounded-full bg-emerald-400/10 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
            {items.length} lines
          </span>
        </div>
        <span className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-zinc-500">
          <span className="size-1.5 animate-pulse rounded-full bg-emerald-400" />{" "}
          live
        </span>
      </div>
      <div className="flex justify-center border-b border-white/10 bg-white/[0.02] px-4 py-3">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 rounded-lg text-xs text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
          disabled={!nextCursor || requestedCursor !== null}
          onClick={() => setRequestedCursor(nextCursor)}
        >
          {requestedCursor ? (
            <Loader2 className="mr-2 size-3.5 animate-spin" />
          ) : (
            <ChevronUp className="mr-2 size-3.5" />
          )}
          {requestedCursor
            ? "Loading older"
            : nextCursor
              ? "Load older"
              : "Beginning of retained logs"}
        </Button>
      </div>
      <div className="relative">
        <div
          ref={logViewportRef}
          className="max-h-[min(60vh,680px)] min-h-72 overflow-y-auto overscroll-contain px-3 py-2 font-mono text-[11px] leading-6 sm:text-xs"
          onScroll={(event) => {
            const viewport = event.currentTarget;
            setShowScrollToBottom(
              isAwayFromBottom(
                viewport.scrollTop,
                viewport.clientHeight,
                viewport.scrollHeight,
              ),
            );
          }}
        >
          {items.length ? (
            items.map((item, index) => (
              <div
                key={`${item.id}-${index}`}
                className={`group flex gap-3 rounded-lg px-2 py-1 transition-colors hover:bg-white/[0.05] ${item.stream === "err" ? "text-red-200" : "text-zinc-300"}`}
              >
                <span className="w-32 shrink-0 select-none text-right text-[10px] text-zinc-600 group-hover:text-zinc-400">
                  {item.ts.toISOString().slice(11, 19)} UTC
                </span>
                <span
                  className={`w-8 shrink-0 select-none text-[10px] uppercase ${item.stream === "err" ? "text-red-400" : "text-emerald-400/70"}`}
                >
                  {item.stream}
                </span>
                <span className="min-w-0 whitespace-pre-wrap break-words">
                  {item.message}
                </span>
              </div>
            ))
          ) : (
            <div className="flex min-h-64 flex-col items-center justify-center text-center text-zinc-500">
              <CircleAlert className="mb-3 size-5 text-zinc-600" />
              <p className="text-xs">No log lines match this filter.</p>
              <p className="mt-1 text-[10px] text-zinc-600">
                New output will appear during the next refresh.
              </p>
            </div>
          )}
        </div>
        {showScrollToBottom ? (
          <Button
            type="button"
            size="sm"
            aria-label="Scroll to bottom"
            className="absolute bottom-4 right-4 h-8 rounded-full bg-emerald-400 px-3 text-[11px] text-emerald-950 shadow-lg shadow-black/30 hover:bg-emerald-300"
            onClick={() =>
              logViewportRef.current?.scrollTo({
                top: logViewportRef.current.scrollHeight,
                behavior: "smooth",
              })
            }
          >
            <ArrowDownToLine className="mr-1.5 size-3.5" />
            Scroll to bottom
          </Button>
        ) : null}
      </div>
    </Card>
  );
}
