import type { ServerStatus } from "@/features/server/lib/status";
import type { AlertKind, AlertStatus } from "./types";

const TYPE_LABEL: Record<AlertKind, string> = {
  cpu: "CPU",
  memory: "Memory",
  disk: "Disk",
  offline: "Server",
  online: "Server",
};

export function formatAlertMessage({
  serverName,
  type,
  status,
  value,
  threshold,
}: {
  serverName: string;
  type: AlertKind;
  status: AlertStatus;
  value: number;
  threshold: number;
}): string {
  if (status === "triggered") {
    return `🔴 ${serverName}: ${TYPE_LABEL[type]} ${value.toFixed(1)}% (threshold ${threshold.toFixed(0)}%)`;
  }
  return `🟢 ${serverName}: ${TYPE_LABEL[type]} kembali normal`;
}

export function formatOfflineMessage(serverName: string): string {
  return `📡 ${serverName} offline — tidak ada heartbeat.`;
}

export function formatOnlineMessage(serverName: string): string {
  return `📡 ${serverName} kembali online.`;
}

export interface DigestServer {
  name: string;
  status: ServerStatus;
  cpu: number | null;
  mem: number | null;
  disk: number | null;
  openCount: number;
}

export function formatDigest(
  servers: DigestServer[],
  generatedAt: Date,
): string {
  const date = generatedAt.toISOString().slice(0, 10);
  if (!servers.length) {
    return `📊 VPSentinel digest — ${date}\n\nTidak ada server terdaftar.`;
  }
  const lines = servers.map((server) => {
    const icon =
      server.status === "online"
        ? "🟢"
        : server.status === "stale"
          ? "🟡"
          : "⚫";
    const cpu = server.cpu != null ? `${server.cpu.toFixed(0)}%` : "—";
    const mem = server.mem != null ? `${server.mem.toFixed(0)}%` : "—";
    const disk = server.disk != null ? `${server.disk.toFixed(0)}%` : "—";
    const alerts = server.openCount > 0 ? ` · ${server.openCount} alert` : "";
    return `${icon} ${server.name} — cpu ${cpu} · mem ${mem} · disk ${disk}${alerts}`;
  });
  return `📊 VPSentinel digest — ${date}\n\n${lines.join("\n")}`;
}
