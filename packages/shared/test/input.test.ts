import test from "node:test";
import assert from "node:assert/strict";
import { defaultProject, projectInput, runInput, taskInput } from "../src";

test("validate ordered steps, prompts and database-safe project names", () => {
  const step = { runner: "Atlas", kind: "prompt", prompt: "Explain" };
  const run = { projectId: defaultProject, title: "Check" };
  const valid = (steps: unknown[]) => runInput.safeParse({ ...run, steps }).success;
  assert.equal(projectInput.safeParse({ name: "bad\0project" }).success, false);
  assert.equal(valid([]), false);
  assert.equal(valid([step, { ...step, includePrevious: true }]), true);
  assert.equal(valid(Array(9).fill(step)), false);
  for (const override of [
    { prompt: " " },
    { includePrevious: true },
    { model: "override" },
    { kind: "git" },
  ]) {
    assert.equal(valid([{ ...step, ...override }]), false);
  }
});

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
    { title: "bad\0input" },
    { title: "x".repeat(81) },
  ]) {
    assert.equal(taskInput.safeParse({ kind: "tests", runner: "Nova", ...override }).success, false);
  }
});

test("dependency edges point to unique earlier steps", () => {
  const step = { runner: "Nova", kind: "overview" };
  for (const invalid of [[0], [2], [3], [1, 1]])
    assert.equal(
      runInput.safeParse({
        projectId: defaultProject,
        title: "Invalid",
        steps: [step, { ...step, dependsOn: invalid }],
      }).success,
      false,
    );
});
