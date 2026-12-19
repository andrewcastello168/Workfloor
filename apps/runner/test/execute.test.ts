import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execute } from "../src/execute";

test("workspace scans include line numbers and ignore dependencies", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "workfloor-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, "node_modules"));
  await writeFile(join(dir, "node_modules/lib.ts"), "// TODO hidden");
  await writeFile(join(dir, "example.ts"), "const value = 1;\n// TODO test");
  assert.deepEqual(await execute(dir, "todos"), {
    status: "completed",
    output: "example.ts:2 // TODO test",
  });
  assert.match((await execute(dir, "overview")).output, /^1 source file$/m);
});

test("command failures are returned for the task log", async () => {
  const result = await execute(join(tmpdir(), "missing-workfloor-dir"), "git");
  assert.equal(result.status, "failed");
  assert.match(result.output, /ENOENT/);
});
