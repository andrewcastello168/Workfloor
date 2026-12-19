import test from "node:test";
import assert from "node:assert/strict";
import { taskInput } from "../src";

test("normalizes a task name", () => {
  const parsed = taskInput.parse({ kind: "types", runner: "Atlas", title: "  Verify  " });
  assert.equal(parsed.title, "Verify");
});

test("rejects unknown commands, extra fields, invalid runner and empty or long names", () => {
  for (const override of [
    { kind: "shell" },
    { command: "pwd" },
    { runner: "unknown" },
    { title: " " },
    { title: "x".repeat(81) },
  ]) {
    assert.equal(taskInput.safeParse({ kind: "tests", runner: "Nova", ...override }).success, false);
  }
});
