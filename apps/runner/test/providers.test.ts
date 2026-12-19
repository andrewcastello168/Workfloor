import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Job } from "@workfloor/database";
import { configuration, promptJob } from "../src/providers";

const signal = new AbortController().signal;
const job = {
  workspace: "default",
  kind: "prompt",
  engine: "api",
  approvedAt: new Date().toISOString(),
  prompt: "Explain",
  previous: "123",
  feedback: "Short",
  instructions: "Reviewer",
  model: "allowed",
} as Job;

test("allowlists, approval and workspace checks fail closed", async () => {
  const config = configuration(process.cwd(), { WORKFLOOR_API_MODELS: "allowed" });
  assert.deepEqual(config.capabilities.api, []);
  assert.equal((await promptJob(job, config, signal)).status, "failed");
  assert.throws(() => configuration(process.cwd(), { WORKFLOOR_WORKSPACES: '{"default":"."}' }));
  const ready = configuration(process.cwd(), { OPENAI_API_KEY: "fixture", WORKFLOOR_API_MODELS: "allowed" });
  for (const change of [{ approvedAt: null }, { model: "other" }, { workspace: "unknown" }]) {
    assert.equal((await promptJob({ ...job, ...change }, ready, signal)).status, "failed");
  }
});

test("Responses adapter sends only selected context, reads actual response fields and hides error bodies", async (t) => {
  const config = configuration(process.cwd(), { OPENAI_API_KEY: "fixture", WORKFLOOR_API_MODELS: "allowed" });
  const fetch = t.mock.method(globalThis, "fetch", async (url: string, opts: RequestInit) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    const request = JSON.parse(String(opts.body));
    assert.equal(request.model, "allowed");
    assert.match(request.input, /Reviewer[\s\S]*Explain[\s\S]*123[\s\S]*Short/);
    assert.equal(request.store, false);
    return Response.json({
      status: "completed",
      output: [{ content: [{ type: "output_text", text: "Result" }] }],
      usage: { input_tokens: 8, output_tokens: 2 },
    });
  });
  assert.deepEqual(await promptJob(job, config, signal), {
    status: "completed",
    output: "Result",
    inputTokens: 8,
    outputTokens: 2,
  });
  fetch.mock.mockImplementation(async () => new Response("private content", { status: 401 }));
  const result = await promptJob(job, config, signal);
  assert.equal(result.status, "failed");
  assert.match(result.output, /401/);
  assert.doesNotMatch(result.output, /private/);
});

test("CLI fixture checks fixed read-only arguments, stdin and JSONL usage", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "workfloor-provider-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const bin = join(dir, "fixture");
  await writeFile(
    bin,
    `#!/usr/bin/env node
const assert=require("node:assert/strict")
assert.deepEqual(process.argv.slice(2),["exec","--ephemeral","--sandbox","read-only","--json","--model","allowed","-"])
assert.equal(process.env.OPENAI_API_KEY,undefined)
assert.match(require("node:fs").readFileSync(0,"utf8"),/Explain/)
console.log(JSON.stringify({type:"item.completed",item:{type:"agent_message",text:"CLI result"}}))
console.log(JSON.stringify({type:"turn.completed",usage:{input_tokens:12,output_tokens:3}}))
`,
    { mode: 0o700 },
  );
  const config = configuration(dir, { WORKFLOOR_CODEX_BIN: bin, WORKFLOOR_CLI_MODELS: "allowed" });
  assert.deepEqual(await promptJob({ ...job, engine: "cli" }, config, signal), {
    status: "completed",
    output: "CLI result",
    inputTokens: 12,
    outputTokens: 3,
  });
});
