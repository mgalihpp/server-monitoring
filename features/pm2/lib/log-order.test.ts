/// <reference types="bun-types" />
import { expect, test } from "bun:test";
import { oldestFirst } from "./log-order";

test("orders log pages from oldest to newest", () => {
  expect(
    oldestFirst([
      ["newest", "middle"],
      ["older", "oldest"],
    ]),
  ).toEqual(["oldest", "older", "middle", "newest"]);
});
