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

test("Anthropic Messages accepts only the selected model and returns provider counters", async (t) => {
  const config = configuration(process.cwd(), {
    ANTHROPIC_API_KEY: "private-test",
    WORKFLOOR_ANTHROPIC_MODELS: "test-model",
  });
  const fetch = t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.equal(url, "https://api.anthropic.com/v1/messages");
    assert.equal(new Headers(options.headers).get("x-api-key"), "private-test");
    assert.equal(options.redirect, "error");
    const body = JSON.parse(String(options.body));
    assert.equal(body.model, "test-model");
    assert.equal(body.messages[0].role, "user");
    return Response.json({
      stop_reason: "end_turn",
      content: [{ type: "text", text: "Done private-test" }],
      usage: { input_tokens: 6, output_tokens: 1 },
    });
  });
  const message = { ...job, engine: "anthropic" as const, model: "test-model" };
  assert.equal((await promptJob({ ...message, model: "unknown" }, config, signal)).status, "failed");
  assert.deepEqual(await promptJob(message, config, signal), {
    status: "completed",
    output: "Done [redacted]",
    inputTokens: 6,
    outputTokens: 1,
  });
  assert.equal(fetch.mock.callCount(), 1);
});

test("Claude Code uses a tool-free print session and receives no API key", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "wf-claude-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const bin = join(dir, "claude");
  await writeFile(
    bin,
    `#!/usr/bin/env node
const assert=require("node:assert/strict");
const args=process.argv.slice(2);
assert.ok(args.includes("--print") && args.includes("--strict-mcp-config") && args.includes("--no-session-persistence"));
assert.equal(args[args.indexOf("--tools")+1],"");
assert.equal(process.env.ANTHROPIC_API_KEY,undefined);
assert.match(require("node:fs").readFileSync(0,"utf8"),/Explain/);
console.log(JSON.stringify({type:"result",subtype:"success",result:"Example",usage:{input_tokens:2,output_tokens:1}}));
`,
    { mode: 0o700 },
  );
  const config = configuration(dir, { WORKFLOOR_CLAUDE_BIN: bin, WORKFLOOR_CLAUDE_MODELS: "allowed" });
  assert.deepEqual(await promptJob({ ...job, engine: "claude" }, config, signal), {
    status: "completed",
    output: "Example",
    inputTokens: 2,
    outputTokens: 1,
  });
});

test("reasoning requires a declared effort and reaches the Responses request", async (t) => {
  const config = configuration(process.cwd(), { OPENAI_API_KEY: "example", WORKFLOOR_API_MODELS: "allowed" });
  config.capabilities.efforts = { "api/allowed": ["high"] };
  const fetch = t.mock.method(globalThis, "fetch", async (_url: string, opts: RequestInit) => {
    assert.deepEqual(JSON.parse(String(opts.body)).reasoning, { effort: "high" });
    return Response.json({
      status: "completed",
      output: [{ content: [{ type: "output_text", text: "ok" }] }],
    });
  });
  assert.equal((await promptJob({ ...job, effort: "low" }, config, signal)).status, "failed");
  assert.deepEqual(await promptJob({ ...job, effort: "high" }, config, signal), {
    status: "completed",
    output: "ok",
  });
  assert.equal(fetch.mock.callCount(), 1);
});
