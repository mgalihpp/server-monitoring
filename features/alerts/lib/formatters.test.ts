/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test";
import {
  formatAlertMessage,
  formatDigest,
  formatOfflineMessage,
  formatOnlineMessage,
} from "./formatters";

describe("alert formatters", () => {
  test("formats triggered and resolved alerts", () => {
    expect(
      formatAlertMessage({
        serverName: "vps-01",
        type: "cpu",
        status: "triggered",
        value: 95.2,
        threshold: 90,
      }),
    ).toBe("🔴 vps-01: CPU 95.2% (threshold 90%)");
    expect(
      formatAlertMessage({
        serverName: "vps-01",
        type: "memory",
        status: "resolved",
        value: 10,
        threshold: 90,
      }),
    ).toBe("🟢 vps-01: Memory kembali normal");
  });

  test("formats offline and online messages", () => {
    expect(formatOfflineMessage("vps-01")).toBe(
      "📡 vps-01 offline — tidak ada heartbeat.",
    );
    expect(formatOnlineMessage("vps-01")).toBe("📡 vps-01 kembali online.");
  });

  test("formats a digest with current metrics", () => {
    const text = formatDigest(
      [
        {
          name: "vps-01",
          status: "online",
          cpu: 42,
          mem: 71,
          disk: 30,
          openCount: 1,
        },
        {
          name: "vps-02",
          status: "offline",
          cpu: null,
          mem: null,
          disk: null,
          openCount: 0,
        },
      ],
      new Date("2026-08-10T00:00:00Z"),
    );
    expect(text).toContain("VPSentinel digest — 2026-08-10");
    expect(text).toContain(
      "🟢 vps-01 — cpu 42% · mem 71% · disk 30% · 1 alert",
    );
    expect(text).toContain("⚫ vps-02 — cpu — · mem — · disk —");
  });
});
