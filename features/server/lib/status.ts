export type ServerStatus = "online" | "stale" | "offline";

const ONLINE_WINDOW_MS = 2 * 60 * 1000;
const STALE_WINDOW_MS = 5 * 60 * 1000;

export function serverStatus(
  lastSeenAt: Date | null,
  now: Date = new Date(),
): ServerStatus {
  if (!lastSeenAt) return "offline";
  const elapsedMs = now.getTime() - lastSeenAt.getTime();
  if (elapsedMs < ONLINE_WINDOW_MS) return "online";
  if (elapsedMs < STALE_WINDOW_MS) return "stale";
  return "offline";
}

const BYTE_UNITS = ["B", "KiB", "MiB", "GiB", "TiB"] as const;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const i = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    BYTE_UNITS.length - 1,
  );
  const value = bytes / 1024 ** i;
  const rounded =
    value >= 10 || i === 0 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${rounded} ${BYTE_UNITS[i]}`;
}

export function formatRate(bytesPerSec: number): string {
  return `${formatBytes(bytesPerSec)}/s`;
}

export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s % 60}s`;
  return `${s}s`;
}
