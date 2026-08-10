/// <reference types="bun-types" />
import { expect, test } from "bun:test";
import { getBottomScrollTop, isAwayFromBottom } from "./log-scroll";

test("calculates the initial scroll position at the newest log", () => {
  expect(getBottomScrollTop(600, 400)).toBe(200);
});

test("detects when the log viewport is away from the bottom", () => {
  expect(isAwayFromBottom(100, 400, 600)).toBe(true);
  expect(isAwayFromBottom(175, 400, 600)).toBe(true);
  expect(isAwayFromBottom(176, 400, 600)).toBe(false);
});
