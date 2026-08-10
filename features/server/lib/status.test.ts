/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test";
import {
  formatBytes,
  formatDuration,
  formatRate,
  serverStatus,
} from "./status";

describe("serverStatus", () => {
  const now = new Date("2026-08-10T12:00:00Z");
  test("classifies heartbeat windows", () => {
    expect(serverStatus(null, now)).toBe("offline");
    expect(serverStatus(new Date("2026-08-10T11:59:30Z"), now)).toBe("online");
    expect(serverStatus(new Date("2026-08-10T11:57:00Z"), now)).toBe("stale");
    expect(serverStatus(new Date("2026-08-10T11:50:00Z"), now)).toBe("offline");
  });
});

describe("formatters", () => {
  test("formats bytes and rates", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1536 * 1024)).toBe("1.5 MiB");
    expect(formatRate(2048)).toBe("2 KiB/s");
  });
  test("formats durations", () => {
    expect(formatDuration(45)).toBe("45s");
    expect(formatDuration(125)).toBe("2m 5s");
    expect(formatDuration(3 * 86400 + 4 * 3600 + 12 * 60)).toBe("3d 4h 12m");
  });
});
