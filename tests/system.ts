import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { connect } from "@workfloor/database";

// Start real services with an isolated PostgreSQL namespace. An explicit
// per-run model identifier prevents pointing the browser at an existing app.
async function main() {
  const admin = connect();
  const schema = "system_" + randomUUID().replaceAll("-", "");
  const model = "fixture-system-" + schema.slice(-10);
  const root = await mkdtemp(join(tmpdir(), "wf-system-"));
  const source = join(root, "source"),
    storage = join(root, "checkpoints");
  const children: ChildProcess[] = [];
  let created = false;
  try {
    const url = new URL(
      process.env.DATABASE_URL ?? "postgres://workfloor:workfloor@127.0.0.1:5432/workfloor",
    );
    if (!["localhost", "127.0.0.1"].includes(url.hostname)) throw Error("Use a local development database.");
    await admin.schema.createSchema(schema);
    created = true;
    url.searchParams.set("options", "-csearch_path=" + schema);
    const database = connect(url.href);
    try {
      const check = await database.raw("select current_schema() as name");
      assert.equal(check.rows[0].name, schema);
      await database.migrate.latest();
    } finally {
      await database.destroy();
    }
    await mkdir(source);
    await mkdir(storage);
    const git = (cwd: string, ...args: string[]) =>
      execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
    git(source, "init", "-q");
    await writeFile(join(source, "example.ts"), "export const count = 1;\n");
    await writeFile(
      join(source, "checkpoint.test.mjs"),
      `import {test} from "node:test";
import assert from "node:assert/strict";
import {count} from "./example.ts";
import {existsSync,writeFileSync} from "node:fs";
test("committed content and filesystem isolation",()=>{
assert.equal(count,2);
assert.equal(existsSync(".git"),false);
assert.equal(process.env.DATABASE_URL,undefined);
assert.throws(()=>writeFileSync("danger","x"));
});
`,
    );
    git(source, "add", "example.ts", "checkpoint.test.mjs");
    git(source, "-c", "user.name=Test", "-c", "user.email=test@localhost", "commit", "-qm", "initial");
    const base = git(source, "rev-parse", "HEAD");
    const port = Number(process.env.TEST_WEB_PORT ?? 3141);
    const baseURL = "http://127.0.0.1:" + port;
    const env = {
      ...process.env,
      DATABASE_URL: url.href,
      OPENAI_API_KEY: "",
      ANTHROPIC_API_KEY: "",
      WORKFLOOR_CLAUDE_BIN: "",
      WORKFLOOR_ANTHROPIC_MODELS: "",
      WORKFLOOR_CLAUDE_MODELS: "",
      WORKFLOOR_REASONING: "",
      WORKFLOOR_API_MODELS: "",
      WORKFLOOR_PLANNER: "",
      WORKFLOOR_CODEX_BIN: "",
      WORKFLOOR_CLI_MODELS: "",
      WORKFLOOR_CHECKPOINTS: "",
      WORKFLOOR_GITHUB: "0",
      WORKFLOOR_CHECK_IMAGE: process.env.WF_TEST_CHECK_IMAGE ?? "",
      WORKFLOOR_WORKSPACES: "{}",
      WORKFLOOR_ROOT: source,
    };
    function launch(args: string[], overrides: NodeJS.ProcessEnv = {}) {
      const child = spawn(process.execPath, args, { stdio: "inherit", env: { ...env, ...overrides } });
      children.push(child);
      return child;
    }
    launch(["apps/api/dist/main.js"]);
    launch(["apps/runner/dist/main.js"], {
      WORKFLOOR_CODEX_BIN: resolve("tests/fixture-planner.ts"),
      WORKFLOOR_CLI_MODELS: model + ",fixture-second",
      WORKFLOOR_PLANNER: "cli/" + model,
      WORKFLOOR_CHECKPOINTS: storage,
    });
    launch([
      "apps/web/node_modules/next/dist/bin/next",
      "start",
      "apps/web",
      "-H",
      "127.0.0.1",
      "-p",
      String(port),
    ]);
    for (let i = 0; i < 45; i++) {
      await delay(500);
      if (children.some((c) => c.exitCode !== null || c.signalCode))
        throw Error("Check API_PORT and TEST_WEB_PORT for collisions.");
      const floor = await fetch(baseURL + "/api/floor", { signal: AbortSignal.timeout(1500) })
        .then((r) => r.json())
        .catch(() => null);
      if (
        floor?.online?.length === 4 &&
        floor.workers.every(
          (w: { capabilities: { planner?: { model: string } } }) => w.capabilities.planner?.model === model,
        )
      ) {
        const test = launch(["node_modules/@playwright/test/cli.js", "test"], {
          WEB_URL: baseURL,
          WF_TEST_PLANNER: "1",
          WF_TEST_CHECKPOINTS: "1",
        });
        const [code] = await once(test, "exit");
        assert.equal(code, 0, "Browser tests failed");
        const task = await admin.withSchema(schema).table("tasks").whereNotNull("checkpoint").first();
        assert.equal(task.checkpoint.base, base);
        const folder = join(storage, task.id);
        assert.equal(git(folder, "rev-parse", "HEAD"), task.checkpoint.commit);
        assert.equal(git(folder, "show", "HEAD:example.ts"), "export const count = 2;");
        assert.equal(git(source, "rev-parse", "HEAD"), base);
        assert.equal(await readFile(join(source, "example.ts"), "utf8"), "export const count = 1;\n");
        console.log("Verified isolated commit and unchanged source.");
        return;
      }
    }
    throw Error("Production stack unavailable. Rebuild with the same API_PORT.");
  } finally {
    await Promise.all(
      children.map(async (child) => {
        if (child.exitCode !== null || child.signalCode) return;
        const closed = once(child, "exit");
        child.kill("SIGTERM");
        const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
        await closed;
        clearTimeout(timer);
      }),
    );
    if (created) await admin.raw("DROP SCHEMA ?? CASCADE", [schema]);
    await admin.destroy();
    await rm(root, { recursive: true, force: true });
  }
}
void main().catch((error) => {
  console.error(error instanceof Error ? error.message : "System test failed");
  process.exitCode = 1;
});
