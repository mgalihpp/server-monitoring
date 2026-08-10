/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test";
import { buildPayload, type RawMetrics } from "../src/collector";

const os = {
  hostname: "vps-01",
  distro: "Ubuntu",
  release: "24.04",
  arch: "x64",
  kernel: "6.8.0",
};

const raw: RawMetrics = {
  currentLoad: {
    avgLoad: 0,
    currentLoad: 42.3,
    cpus: [{ load: 41 }, { load: 43 }],
  } as never,
  mem: {
    total: 16_777_216,
    used: 8_000_000,
    swaptotal: 2_000_000,
    swapused: 100_000,
  } as never,
  fsSize: [
    { fs: "/dev/sda1", mount: "/", size: 51_200, used: 21_000, use: 41 },
    { fs: "/dev/sdb1", mount: "/data", size: 100_000, used: 50_000, use: 50 },
  ] as never,
  networkStats: [
    { iface: "eth0", operstate: "up", rx_sec: 15_200, tx_sec: 3_100 },
    { iface: "lo", operstate: "up", rx_sec: 1_000, tx_sec: 1_000 },
  ] as never,
  networkConnections: [
    { protocol: "tcp" },
    { protocol: "tcp" },
    { protocol: "udp" },
    { protocol: "udp" },
  ] as never,
  processes: {
    list: [
      { pid: 1, name: "systemd", cpu: 0.1, mem: 0.3 },
      { pid: 2, name: "high", cpu: 99.9, mem: 1 },
    ],
  } as never,
  cpuTemp: 55.2,
  uptime: 86_400,
  load: [0.8, 0.6, 0.5],
  os,
};

describe("buildPayload", () => {
  test("maps cpu usage, per-core, and load", () => {
    const p = buildPayload(raw);
    expect(p.cpu.usage).toBe(42.3);
    expect(p.cpu.load).toEqual([0.8, 0.6, 0.5]);
    expect(p.cpu.temp).toBe(55.2);
    expect(p.cpu.perCore).toEqual([41, 43]);
  });

  test("computes memory percentages", () => {
    const p = buildPayload(raw);
    expect(p.memory.usedPercent).toBeCloseTo((8_000_000 / 16_777_216) * 100, 5);
    expect(p.memory.swapUsedPercent).toBeCloseTo(
      (100_000 / 2_000_000) * 100,
      5,
    );
  });

  test("maps disk entries", () => {
    const p = buildPayload(raw);
    expect(p.disk).toHaveLength(2);
    expect(p.disk[0]).toEqual({
      fs: "/dev/sda1",
      mount: "/",
      size: 51_200,
      used: 21_000,
      usePercent: 41,
    });
  });

  test("sums up interfaces for network rates", () => {
    const p = buildPayload(raw);
    expect(p.network.rxBytesPerSec).toBe(16_200);
    expect(p.network.txBytesPerSec).toBe(4_100);
    expect(p.network.connections.tcp).toBe(2);
    expect(p.network.connections.udp).toBe(2);
  });

  test("sorts top 10 processes by cpu desc", () => {
    const p = buildPayload(raw);
    expect(p.processes[0]).toEqual({ pid: 2, name: "high", cpu: 99.9, mem: 1 });
  });

  test("uses 0 swap percent when no swap", () => {
    const p = buildPayload({
      ...raw,
      mem: { total: 1, used: 1, swaptotal: 0, swapused: 0 } as never,
    });
    expect(p.memory.swapUsedPercent).toBe(0);
  });

  test("ignores down interfaces and negative rx_sec on first call", () => {
    const p = buildPayload({
      ...raw,
      networkStats: [
        { iface: "eth0", operstate: "up", rx_sec: -1, tx_sec: -1 },
        { iface: "eth1", operstate: "down", rx_sec: 999, tx_sec: 999 },
      ] as never,
    });
    expect(p.network.rxBytesPerSec).toBe(0);
    expect(p.network.txBytesPerSec).toBe(0);
  });
});
