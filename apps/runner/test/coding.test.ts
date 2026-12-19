import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import type { Job } from "@workfloor/database";
import { configuration } from "../src/providers";
import { code } from "../src/coding";

test("approved code creates a private commit and rejects path escapes, links and out-of-scope edits", async (t) => {
  const base = await mkdtemp(join(tmpdir(), "workfloor-test-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, "src"),
    storage = join(base, "artifacts");
  await mkdir(root);
  await mkdir(storage);
  const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  git(root, "init", "-q");
  await writeFile(join(root, "a.ts"), "original\n");
  await symlink("a.ts", join(root, "b.ts"));
  git(root, "add", ".");
  git(root, "-c", "user.name=Test", "-c", "user.email=test@localhost", "commit", "-qm", "initial");
  const initial = git(root, "rev-parse", "HEAD");
  const config = configuration(root, {
    WORKFLOOR_CHECKPOINTS: storage,
    OPENAI_API_KEY: "test-credential",
    WORKFLOOR_API_MODELS: "fixture",
  });
  const mock = t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      status: "completed",
      output: [
        {
          content: [
            {
              type: "output_text",
              text: JSON.stringify({ files: [{ path: "a.ts", content: "updated\n" }] }),
            },
          ],
        },
      ],
    }),
  );
  const job = {
    engine: "api",
    workspace: "default",
    model: "fixture",
    prompt: "Edit",
    approvedAt: new Date().toISOString(),
  } as Job;
  const run = (file: string, approvedAt: string | null = job.approvedAt) =>
    code({ ...job, id: randomUUID(), files: [file], approvedAt }, config, new AbortController().signal);
  for (const file of ["../a.ts", "b.ts", ".git/config", "/root.ts"])
    assert.equal((await run(file)).status, "failed");
  assert.equal((await run("a.ts", null)).status, "failed");
  assert.equal(mock.mock.callCount(), 0);
  assert.equal((await run("other.ts")).status, "failed");
  const result = await run("a.ts");
  assert.ok(result.checkpoint, result.output);
  assert.equal(result.checkpoint.base, initial);
  assert.equal(git(join(storage, result.checkpoint.folder), "show", "HEAD:a.ts"), "updated");
  assert.equal(git(root, "rev-parse", "HEAD"), initial);
  assert.equal(await readFile(join(root, "a.ts"), "utf8"), "original\n");
});
