import { loadavg } from "node:os";
import si from "systeminformation";
import type { MetricPayload, OsPayload } from "./types";

/** Subset of systeminformation used by the collector — stubbed in tests. */
export interface SystemInfoApi {
  currentLoad(): Promise<si.Systeminformation.CurrentLoadData>;
  mem(): Promise<si.Systeminformation.MemData>;
  fsSize(): Promise<si.Systeminformation.FsSizeData[]>;
  networkStats(): Promise<si.Systeminformation.NetworkStatsData[]>;
  networkConnections(): Promise<si.Systeminformation.NetworkConnectionsData[]>;
  processes(): Promise<si.Systeminformation.ProcessesData>;
  time(): si.Systeminformation.TimeData;
  osInfo(): Promise<si.Systeminformation.OsData>;
  cpuTemperature(): Promise<si.Systeminformation.CpuTemperatureData>;
}

export interface RawMetrics {
  currentLoad: si.Systeminformation.CurrentLoadData;
  mem: si.Systeminformation.MemData;
  fsSize: si.Systeminformation.FsSizeData[];
  networkStats: si.Systeminformation.NetworkStatsData[];
  networkConnections: si.Systeminformation.NetworkConnectionsData[];
  processes: si.Systeminformation.ProcessesData;
  cpuTemp: number | null;
  uptime: number;
  load: number[];
  os: OsPayload;
}

export function buildPayload(raw: RawMetrics): MetricPayload {
  const {
    currentLoad,
    mem,
    fsSize,
    networkStats,
    networkConnections,
    processes,
  } = raw;

  const upInterfaces = networkStats.filter((n) => n.operstate === "up");
  const rxBytesPerSec = upInterfaces.reduce(
    (s, n) => s + Math.max(0, n.rx_sec ?? 0),
    0,
  );
  const txBytesPerSec = upInterfaces.reduce(
    (s, n) => s + Math.max(0, n.tx_sec ?? 0),
    0,
  );

  const tcp = networkConnections.filter((c) =>
    (c.protocol ?? "").toLowerCase().startsWith("tcp"),
  ).length;
  const udp = networkConnections.filter((c) =>
    (c.protocol ?? "").toLowerCase().startsWith("udp"),
  ).length;

  const topProcesses = [...processes.list]
    .sort((a, b) => b.cpu - a.cpu)
    .slice(0, 10)
    .map((p) => ({ pid: p.pid, name: p.name, cpu: p.cpu, mem: p.mem }));

  const swapUsedPercent =
    mem.swaptotal > 0 ? (mem.swapused / mem.swaptotal) * 100 : 0;

  return {
    cpu: {
      usage: currentLoad.currentLoad,
      load: raw.load,
      temp: raw.cpuTemp,
      perCore: currentLoad.cpus.map((c) => c.load),
    },
    memory: {
      total: mem.total,
      used: mem.used,
      usedPercent: mem.total > 0 ? (mem.used / mem.total) * 100 : 0,
      swap: mem.swaptotal,
      swapUsedPercent,
    },
    disk: fsSize.map((d) => ({
      fs: d.fs,
      mount: d.mount,
      size: d.size,
      used: d.used,
      usePercent: d.use ?? 0,
    })),
    network: { rxBytesPerSec, txBytesPerSec, connections: { tcp, udp } },
    processes: topProcesses,
    uptime: raw.uptime,
    os: raw.os,
  };
}

export function createCollector(api: SystemInfoApi = si) {
  return {
    async collect(): Promise<MetricPayload> {
      const [
        currentLoad,
        mem,
        fsSize,
        networkStats,
        networkConnections,
        processes,
        osInfo,
      ] = await Promise.all([
        api.currentLoad(),
        api.mem(),
        api.fsSize(),
        api.networkStats(),
        api.networkConnections(),
        api.processes(),
        api.osInfo(),
      ]);
      const time = api.time();

      let cpuTemp: number | null = null;
      try {
        const temp = await api.cpuTemperature();
        cpuTemp = typeof temp.main === "number" ? temp.main : null;
      } catch {
        cpuTemp = null;
      }

      return buildPayload({
        currentLoad,
        mem,
        fsSize,
        networkStats,
        networkConnections,
        processes,
        cpuTemp,
        uptime: time.uptime,
        load: loadavg(),
        os: {
          hostname: osInfo.hostname,
          distro: osInfo.distro,
          release: osInfo.release,
          arch: osInfo.arch,
          kernel: osInfo.kernel,
        },
      });
    },
  };
}
