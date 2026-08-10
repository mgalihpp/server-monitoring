import type { Prisma } from "@prisma/client";

export interface MetricProcess {
  pid: number;
  name: string;
  cpu: number;
  mem: number;
}

export interface MetricView {
  cpuUsage: number;
  cpuLoad: number[];
  cpuTemp: number | null;
  memUsedPercent: number;
  memTotal: number;
  memUsed: number;
  diskMax: number;
  disk: Array<{
    fs: string;
    mount: string;
    size: number;
    used: number;
    usePercent: number;
  }>;
  netRx: number;
  netTx: number;
  connections: { tcp: number; udp: number };
  uptime: number;
  processes: MetricProcess[];
  os: {
    hostname: string;
    distro: string;
    release: string;
    arch: string;
    kernel: string;
  } | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function asNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function parseMetric(
  payload: Prisma.JsonValue | null | undefined,
): MetricView | null {
  const p = asRecord(payload);
  if (!p) return null;

  const cpu = asRecord(p.cpu);
  const memory = asRecord(p.memory);
  const network = asRecord(p.network);
  const os = asRecord(p.os);
  const disk = asArray(p.disk).map((item) => {
    const d = asRecord(item);
    return {
      fs: asString(d?.fs),
      mount: asString(d?.mount),
      size: asNumber(d?.size),
      used: asNumber(d?.used),
      usePercent: asNumber(d?.usePercent),
    };
  });
  const processes = asArray(p.processes).map((item) => {
    const process = asRecord(item);
    return {
      pid: asNumber(process?.pid),
      name: asString(process?.name),
      cpu: asNumber(process?.cpu),
      mem: asNumber(process?.mem),
    };
  });

  return {
    cpuUsage: asNumber(cpu?.usage),
    cpuLoad: asArray(cpu?.load).map(asNumber),
    cpuTemp: typeof cpu?.temp === "number" ? cpu.temp : null,
    memUsedPercent: asNumber(memory?.usedPercent),
    memTotal: asNumber(memory?.total),
    memUsed: asNumber(memory?.used),
    diskMax: disk.reduce((max, item) => Math.max(max, item.usePercent), 0),
    disk,
    netRx: asNumber(network?.rxBytesPerSec),
    netTx: asNumber(network?.txBytesPerSec),
    connections: {
      tcp: asNumber(asRecord(network?.connections)?.tcp),
      udp: asNumber(asRecord(network?.connections)?.udp),
    },
    uptime: asNumber(p.uptime),
    processes,
    os: os
      ? {
          hostname: asString(os.hostname),
          distro: asString(os.distro),
          release: asString(os.release),
          arch: asString(os.arch),
          kernel: asString(os.kernel),
        }
      : null,
  };
}

export function topProcesses(view: MetricView, n = 5): MetricProcess[] {
  return [...view.processes].sort((a, b) => b.cpu - a.cpu).slice(0, n);
}
