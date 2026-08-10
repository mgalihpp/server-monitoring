/// <reference types="bun-types" />
import { expect, test } from "bun:test";
import { isAwayFromBottom } from "./log-scroll";

test("detects when the log viewport is away from the bottom", () => {
  expect(isAwayFromBottom(100, 400, 600)).toBe(true);
  expect(isAwayFromBottom(175, 400, 600)).toBe(true);
  expect(isAwayFromBottom(176, 400, 600)).toBe(false);
});
