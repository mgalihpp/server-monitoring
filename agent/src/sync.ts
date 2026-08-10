import type { AlertConfig, MetricDb } from "./types";

/** Polls AlertConfig from the DB and pushes it to onChange. Returns a stop function. */
export function startConfigSync(
  db: MetricDb,
  intervalMs: number,
  onChange: (config: AlertConfig) => void,
): () => void {
  const poll = () => {
    db.fetchAlertConfig()
      .then(onChange)
      .catch((err) => {
        console.error("[sync] fetchAlertConfig failed:", err);
      });
  };
  poll();
  const timer = setInterval(poll, intervalMs);
  return () => clearInterval(timer);
}
