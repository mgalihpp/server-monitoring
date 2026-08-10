import type { MetricDb } from "./types";

/** Returns a stop function. Logs and swallows heartbeat errors so a DB blip never crashes the agent. */
export function startHeartbeat(db: MetricDb, intervalMs: number): () => void {
  const timer = setInterval(() => {
    db.updateHeartbeat().catch((err) => {
      console.error("[heartbeat] update failed:", err);
    });
  }, intervalMs);
  return () => clearInterval(timer);
}
