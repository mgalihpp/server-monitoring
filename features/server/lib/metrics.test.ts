/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test";
import { parseMetric, topProcesses } from "./metrics";

const payload = {
  cpu: { usage: 42.5, load: [1.1, 0.9, 0.8], temp: 61.2 },
  memory: { total: 8 * 1024 ** 3, used: 4 * 1024 ** 3, usedPercent: 50 },
  disk: [{ fs: "/dev/sda1", mount: "/", size: 10, used: 3, usePercent: 30 }],
  network: {
    rxBytesPerSec: 1000,
    txBytesPerSec: 500,
    connections: { tcp: 12, udp: 3 },
  },
  processes: [
    { pid: 1, name: "node", cpu: 60, mem: 20 },
    { pid: 2, name: "nginx", cpu: 5, mem: 3 },
  ],
  uptime: 3600,
  os: {
    hostname: "stunob",
    distro: "Ubuntu",
    release: "24.04",
    arch: "x64",
    kernel: "6.8.0",
  },
};

describe("parseMetric", () => {
  test("parses payload and handles bad input", () => {
    const view = parseMetric(payload);
    expect(view?.cpuUsage).toBe(42.5);
    expect(view?.diskMax).toBe(30);
    expect(view?.os?.distro).toBe("Ubuntu");
    expect(parseMetric(null)).toBeNull();
    expect(parseMetric("nope")).toBeNull();
  });
  test("defaults missing fields", () => {
    const view = parseMetric({ cpu: {} });
    expect(view?.cpuUsage).toBe(0);
    expect(view?.disk).toEqual([]);
    expect(view?.os).toBeNull();
  });
});

test("topProcesses sorts and limits", () => {
  const view = parseMetric(payload);
  expect(view && topProcesses(view, 1)[0]?.name).toBe("node");
});
