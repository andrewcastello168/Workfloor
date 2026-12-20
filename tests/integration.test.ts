import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  claim,
  connect,
  enqueue,
  finish,
  snapshot,
  createRun,
  intervene,
  details,
  usage,
  archiveProject,
  WorkflowConflict,
  changeTeam,
  nextMessage,
  expireRequests,
  sendMessage,
  conversation,
  decide,
} from "@workfloor/database";
import { defaultProject, runInput } from "@workfloor/shared";

async function database(t: TestContext) {
  const admin = connect();
  const schema = "test_" + randomUUID().replaceAll("-", "");
  await admin.schema.createSchema(schema);
  const db = connect(undefined, [schema]);
  t.after(async () => {
    await db.destroy();
    await admin.raw("DROP SCHEMA ?? CASCADE", [schema]);
    await admin.destroy();
  });
  return db;
}
const completed = { status: "completed" as const, output: "verified" };

test("migrate existing tasks and roll back without losing them", async (t) => {
  const db = await database(t);
  await db.migrate.up();
  const [legacy] = await db("tasks")
    .insert({ title: "Old task", kind: "git", runner: "Nova", output: "preserved", status: "completed" })
    .returning("*");
  await db.migrate.latest();
  assert.equal((await details(db, legacy.id)).steps[0].output, "preserved");
  await db.migrate.rollback();
  assert.equal((await db("tasks").first()).output, "preserved");
});

test("competing owners, lease recovery and stale results", async (t) => {
  const db = await database(t);
  await db.migrate.latest();
  const job = await enqueue(db, { kind: "types", runner: "Nova" });
  assert.equal((await snapshot(db)).queued, 1);
  const owners = [randomUUID(), randomUUID()];
  const results = await Promise.all(owners.map((id) => claim(db, "Nova", id)));
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal((await snapshot(db)).active[0].id, job.id);
  await db("runners").update({ heartbeat: new Date(0) });
  const newOwner = randomUUID();
  assert.equal((await claim(db, "Nova", newOwner))?.id, job.id);
  assert.equal(await finish(db, "Nova", owners[results.findIndex(Boolean)], job.id, completed), 0);
  assert.equal(await finish(db, "Nova", newOwner, job.id, completed), 1);
  assert.equal((await snapshot(db)).recent[0].status, "completed");
  assert.equal((await db("tasks").first()).output, "verified");
  await db.migrate.rollback();
  assert.equal(await db.schema.hasTable("tasks"), false);
});

test("binary bytes in command output cannot trap a check in the retry queue", async (t) => {
  const db = await database(t);
  await db.migrate.latest();
  const owner = randomUUID();
  const task = await enqueue(db, { kind: "tests", runner: "Nova" });
  assert.ok(await claim(db, "Nova", owner));
  await finish(db, "Nova", owner, task.id, { ...completed, output: "a\0b" });
  const run = await details(db, task.runId);
  assert.equal(run.status, "completed");
  assert.equal(run.steps[0].output, "a\uFFFDb");
  assert.equal(await claim(db, "Nova", owner), undefined);
});

test("ordered handoff, pause, explicit approval, snapshot settings and metered usage", async (t) => {
  const db = await database(t);
  await db.migrate.latest();
  const owner = randomUUID();
  await db("runners")
    .where({ name: "Pixel" })
    .update({
      engine: "api",
      model: "test-model",
      capabilities: { cli: [], api: ["test-model"], roots: ["default"] },
    });
  const run = await createRun(
    db,
    runInput.parse({
      projectId: defaultProject,
      title: "Handoff",
      steps: [
        { runner: "Sage", kind: "overview" },
        { runner: "Pixel", kind: "prompt", prompt: "Summarize", includePrevious: true },
      ],
    }),
  );
  await db("runners").where({ name: "Pixel" }).update({ model: "other" });
  assert.equal(await claim(db, "Pixel", owner), undefined);
  const first = await claim(db, "Sage", owner);
  assert.ok(first);
  await intervene(db, run.id, { action: "pause", step: 1, note: "" });
  await finish(db, "Sage", owner, first.id, completed);
  assert.equal((await details(db, run.id)).status, "paused");
  await intervene(db, run.id, { action: "resume", step: 2, note: "" });
  assert.equal((await details(db, run.id)).status, "review");
  assert.equal(await claim(db, "Pixel", owner), undefined);
  const approve = () => intervene(db, run.id, { action: "approve", step: 2, note: "Keep it brief" });
  const decisions = await Promise.allSettled([approve(), approve()]);
  assert.equal(decisions.filter((r) => r.status === "fulfilled").length, 1);
  const next = await claim(db, "Pixel", owner);
  assert.ok(next);
  assert.equal(next.previous, "verified");
  assert.equal(next.model, "test-model");
  assert.equal(next.feedback, "Keep it brief");
  await finish(db, "Pixel", owner, next.id, { ...completed, inputTokens: 7, outputTokens: 9 });
  assert.equal((await details(db, run.id)).status, "completed");
  assert.equal((await usage(db, defaultProject)).find((row) => row.runner === "Pixel").outputTokens, 9);
});

test("interrupted provider call is never automatically replayed", async (t) => {
  const db = await database(t);
  await db.migrate.latest();
  await db("runners")
    .where({ name: "Atlas" })
    .update({ engine: "cli", model: "test", capabilities: { cli: ["test"] } });
  const run = await createRun(
    db,
    runInput.parse({
      projectId: defaultProject,
      title: "Review",
      steps: [{ runner: "Atlas", kind: "prompt", prompt: "Test" }],
    }),
  );
  await intervene(db, run.id, { action: "approve", step: 1, note: "" });
  assert.ok(await claim(db, "Atlas", randomUUID()));
  await db("runners").update({ heartbeat: new Date(0) });
  assert.equal(await claim(db, "Atlas", randomUUID()), undefined);
  assert.equal((await details(db, run.id)).status, "failed");
});

test("cancel, reject and failure stop downstream jobs, protect archives and ignore late writes", async (t) => {
  const db = await database(t);
  await db.migrate.latest();
  const [project] = await db("projects").insert({ name: "Archive test" }).returning("*");
  const owner = randomUUID();
  for (const action of ["reject", "cancel", "fail"] as const) {
    const run = await createRun(
      db,
      runInput.parse({
        projectId: project.id,
        title: action,
        steps: [
          { runner: "Nova", kind: "git", review: action === "reject" },
          { runner: "Pixel", kind: "tests" },
        ],
      }),
    );
    await assert.rejects(archiveProject(db, project.id, true), WorkflowConflict);
    const first = await claim(db, "Nova", owner);
    if (action === "fail")
      await finish(db, "Nova", owner, first!.id, { status: "failed", output: "failure" });
    else await intervene(db, run.id, { action, step: 1, note: "stop" });
    if (first) assert.equal(await finish(db, "Nova", owner, first.id, completed), 0);
    assert.equal((await details(db, run.id)).steps[1].status, "cancelled");
  }
  await archiveProject(db, project.id, true);
  await assert.rejects(
    enqueue(db, { projectId: project.id, kind: "git", runner: "Atlas" }),
    WorkflowConflict,
  );
});

test("new members belong to selected projects and unfinished handoffs prevent removal", async (t) => {
  const db = await database(t);
  await db.migrate.latest();
  const [other] = await db("projects").insert({ name: "Second" }).returning("*");
  const project = await changeTeam(db, defaultProject, {
    action: "create",
    profile: {
      displayName: "Emma",
      role: "Operations",
      avatar: 4,
      engine: "local",
      model: null,
      instructions: "",
    },
  });
  const runner = project.team.at(-1)!;
  const task = { kind: "git" as const, runner };
  await assert.rejects(enqueue(db, { ...task, projectId: other.id }), WorkflowConflict);
  const queued = await enqueue(db, task);
  const remove = () => changeTeam(db, defaultProject, { action: "remove", worker: runner });
  await assert.rejects(remove(), WorkflowConflict);
  const owner = randomUUID();
  assert.equal((await claim(db, runner, owner))?.id, queued.id);
  await assert.rejects(remove(), WorkflowConflict);
  await finish(db, runner, owner, queued.id, completed);
  await remove();
  assert.equal((await details(db, queued.runId)).steps[0].output, "verified");
  await changeTeam(db, other.id, { action: "add", worker: runner });
  assert.ok(await enqueue(db, { ...task, projectId: other.id }));
});

test("planner turns require the advertised provider and are claimed only once", async (t) => {
  const db = await database(t);
  await db.migrate.latest();
  const planner = { engine: "cli" as const, model: "test" };
  const input = { ...planner, message: "Hello", after: 0 };
  await assert.rejects(sendMessage(db, defaultProject, input), WorkflowConflict);
  await db("runners").update({ capabilities: { planner }, heartbeat: db.fn.now() });
  const turn = await sendMessage(db, defaultProject, input);
  await assert.rejects(sendMessage(db, defaultProject, input), WorkflowConflict);
  const claims = await Promise.all([nextMessage(db, planner), nextMessage(db, planner)]);
  assert.equal(claims.filter(Boolean).length, 1);
  assert.equal((await conversation(db, defaultProject)).turns[0].id, turn.id);
  assert.equal(await db("runs").first(), undefined);
});

test("superseded and duplicate proposal approvals cannot enqueue work", async (t) => {
  const db = await database(t);
  await db.migrate.latest();
  const proposal = {
    title: "Audit",
    team: [
      { displayName: "Emma", role: "Auditor", instructions: "", engine: "local", model: null, avatar: 1 },
    ],
    steps: [{ worker: "Emma", kind: "git" }],
  };
  const insert = async () =>
    (
      await db("turns")
        .insert({
          projectId: defaultProject,
          engine: "cli",
          model: "test",
          message: "inspect",
          status: "answered",
          proposal,
        })
        .returning("*")
    )[0];
  const previous = await insert();
  const current = await insert();
  const approve = (id: number) => decide(db, defaultProject, { id, decision: "approve" });
  await assert.rejects(approve(previous.id), WorkflowConflict);
  assert.equal(await db("runs").first(), undefined);
  const results = await Promise.allSettled([approve(current.id), approve(current.id)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await db("runs")).length, 1);
  assert.ok(await db("runners").where({ displayName: "Emma" }).first());
});

test("parallel branches join only after all parents finish and unrelated work survives failure", async (t) => {
  const db = await database(t);
  await db.migrate.latest();
  const owner = randomUUID();
  for (const fail of [false, true]) {
    const run = await createRun(
      db,
      runInput.parse({
        projectId: defaultProject,
        title: "Branches",
        steps: [
          { runner: "Nova", kind: "overview" },
          { runner: "Atlas", kind: "git", dependsOn: [] },
          { runner: "Sage", kind: "tests", dependsOn: [1, 2] },
        ],
      }),
    );
    const a = await claim(db, "Nova", owner);
    const b = await claim(db, "Atlas", owner);
    assert.ok(a && b);
    assert.equal((await snapshot(db)).active.length, 2);
    await finish(db, "Nova", owner, a.id, fail ? { status: "failed", output: "failure" } : completed);
    assert.equal(await claim(db, "Sage", owner), undefined);
    assert.equal(await finish(db, "Atlas", owner, b.id, completed), 1);
    const c = await claim(db, "Sage", owner);
    if (!fail) {
      assert.ok(c);
      await finish(db, "Sage", owner, c.id, completed);
    } else assert.equal(c, undefined);
    const detail = await details(db, run.id);
    assert.equal(detail.status, fail ? "failed" : "completed");
    assert.equal(detail.completed, fail ? 1 : 3);
  }
});

test("one revision transfers queued work, preserves a checkpoint and leaves active work running", async (t) => {
  const db = await database(t);
  await db.migrate.latest();
  const run = await createRun(
    db,
    runInput.parse({
      projectId: defaultProject,
      title: "Transfer",
      steps: [
        { runner: "Nova", kind: "git" },
        { runner: "Atlas", kind: "overview" },
        { runner: "Pixel", kind: "todos" },
      ],
    }),
  );
  const owner = randomUUID();
  const first = await claim(db, "Nova", owner);
  await finish(db, "Nova", owner, first!.id, {
    ...completed,
    inputTokens: 4,
    outputTokens: 3,
    checkpoint: { folder: "example", base: "base", commit: "result" },
  });
  const active = await claim(db, "Atlas", owner);
  const planner = { engine: "cli" as const, model: "test" };
  await db("runners").where({ name: "Sage" }).update({ heartbeat: db.fn.now(), capabilities: { planner } });
  const rev = {
    team: [{ displayName: "Sage", avatar: 2, role: "Lead", engine: "local", model: null, instructions: "" }],
    remove: ["Pixel"],
    changes: [
      { step: 3, task: { worker: "Sage", kind: "git", dependsOn: [2] } },
      { step: 4, task: { worker: "Sage", kind: "overview", dependsOn: [3] } },
    ],
    impact: "Transfer",
    rework: "None",
  };
  const turn = await sendMessage(db, defaultProject, {
    ...planner,
    targetId: run.id,
    message: "Move it",
    after: 0,
  });
  const approve = () => decide(db, defaultProject, { id: turn.id, decision: "approve" });
  await db("turns")
    .where({ id: turn.id })
    .update({ status: "answered", revision: { ...rev, changes: [] } });
  await assert.rejects(approve(), WorkflowConflict);
  await db("turns").where({ id: turn.id }).update({ revision: rev });
  await approve();
  const data = await details(db, run.id);
  assert.equal(data.steps[0].checkpoint.commit, "result");
  assert.equal(data.steps[0].inputTokens, 4);
  assert.equal(data.completed, 1);
  assert.equal(data.total, 4);
  assert.equal(data.version, 2);
  assert.equal(data.steps[1].status, "running");
  assert.equal(data.steps[2].runner, "Sage");
  assert.equal(await finish(db, "Atlas", owner, active!.id, completed), 1);
  assert.equal((await claim(db, "Sage", owner))?.step, 3);
  assert.equal((await db("revisions")).length, 1);
  await assert.rejects(approve(), WorkflowConflict);
});

test("an approval cannot replace a step that started while the proposal was open", async (t) => {
  const db = await database(t);
  await db.migrate.latest();
  const run = await createRun(
    db,
    runInput.parse({ projectId: defaultProject, title: "Race", steps: [{ runner: "Nova", kind: "git" }] }),
  );
  const planner = { engine: "cli" as const, model: "test" };
  await db("runners").update({ heartbeat: db.fn.now(), capabilities: { planner } });
  const turn = await sendMessage(db, defaultProject, {
    ...planner,
    targetId: run.id,
    message: "Cancel task",
    after: 0,
  });
  await db("turns").update({
    status: "answered",
    revision: { team: [], remove: [], changes: [{ step: 1, task: null }], impact: "Cancel", rework: "None" },
  });
  await claim(db, "Nova", randomUUID());
  await assert.rejects(decide(db, defaultProject, { id: turn.id, decision: "approve" }), WorkflowConflict);
  await decide(db, defaultProject, { id: turn.id, decision: "dismiss" });
  assert.equal((await details(db, run.id)).status, "running");
  assert.equal((await db("revisions")).length, 0);
});

test("a fast check emits durable start and completion events between snapshots", async (t) => {
  const db = await database(t);
  await db.migrate.latest();
  const job = await enqueue(db, { kind: "overview", runner: "Nova" });
  const owner = randomUUID();
  await claim(db, "Nova", owner);
  await finish(db, "Nova", owner, job.id, completed);
  assert.deepEqual(
    (await snapshot(db)).activity.map((a) => a.event),
    ["completed", "running"],
  );
});

test("expired planner requests cannot be claimed and earlier usage is preserved", async (t) => {
  const db = await database(t);
  await db.migrate.latest();
  const planner = { engine: "cli" as const, model: "fixture" };
  await db("runners").update({ heartbeat: db.fn.now(), capabilities: { planner } });
  await db("turns").insert({
    ...planner,
    projectId: defaultProject,
    message: "First",
    status: "answered",
    inputTokens: 9,
    outputTokens: 2,
  });
  const [stale] = await db("turns")
    .insert({ ...planner, projectId: defaultProject, message: "Later", createdAt: new Date(0) })
    .returning("*");
  assert.equal(await nextMessage(db, planner), undefined);
  await expireRequests(db);
  const history = await conversation(db, defaultProject);
  assert.equal(history.turns.at(-1)?.status, "failed");
  assert.ok(history.usage);
  assert.equal(Number(history.usage.input), 9);
  assert.equal(Number(history.usage.output), 2);
  await sendMessage(db, defaultProject, { ...planner, after: stale.id, message: "New message" });
  assert.equal((await nextMessage(db, planner))?.turn.message, "New message");
});

test("automatic context isolates projects, excludes task contents and separates finished work", async (t) => {
  const db = await database(t);
  await db.migrate.latest();
  const planner = { engine: "cli" as const, model: "fixture" };
  const owner = randomUUID();
  const done = await enqueue(db, { kind: "git", runner: "Nova" });
  await claim(db, "Nova", owner);
  await finish(db, "Nova", owner, done.id, completed);
  const [other] = await db("projects").insert({ name: "Private" }).returning("*");
  const outside = await enqueue(db, { projectId: other.id, kind: "overview", runner: "Atlas" });
  const waiting = await enqueue(db, { kind: "todos", runner: "Pixel" });
  await db("tasks")
    .where({ id: waiting.id })
    .update({ prompt: "private prompt", files: ["private.ts"], output: "private output" });
  await db("runners").where({ name: "Sage" }).update({ heartbeat: db.fn.now(), capabilities: { planner } });
  await sendMessage(db, defaultProject, { ...planner, after: 0, message: "Change the assignment" });
  const result = await nextMessage(db, planner);
  assert.ok(result);
  const { context, targets } = result;
  assert.ok(context.activeRuns);
  assert.deepEqual(
    context.activeRuns.map((r) => r.id),
    [waiting.runId],
  );
  assert.equal(context.lastCompleted.id, done.runId);
  assert.equal(targets[0].tasks[0].prompt, "private prompt");
  assert.ok(!JSON.stringify(context).includes(outside.runId));
  assert.doesNotMatch(JSON.stringify(context), /private prompt|private\.ts|private output|verified/);
});

test("a question keeps the last card actionable only after the reply is ready", async (t) => {
  const db = await database(t);
  await db.migrate.latest();
  const planner = { engine: "cli" as const, model: "fixture" };
  await db("runners").update({ heartbeat: db.fn.now(), capabilities: { planner } });
  const [card] = await db("turns")
    .insert({
      ...planner,
      projectId: defaultProject,
      status: "answered",
      message: "Check Git",
      proposal: {
        title: "Audit",
        team: [
          { displayName: "Nova", role: "Auditor", avatar: 1, engine: "local", model: null, instructions: "" },
        ],
        steps: [{ worker: "Nova", kind: "git" }],
      },
    })
    .returning("*");
  const question = await sendMessage(db, defaultProject, {
    ...planner,
    after: card.id,
    message: "What will happen?",
  });
  const approve = () => decide(db, defaultProject, { decision: "approve", id: card.id });
  await assert.rejects(approve(), WorkflowConflict);
  await db("turns").where({ id: question.id }).update({ status: "answered", reply: "A Git check." });
  assert.ok((await approve()).runId);
  await assert.rejects(approve(), WorkflowConflict);
});

test("draft worker edits preserve the original, require current models and never start a run", async (t) => {
  const db = await database(t);
  await db.migrate.latest();
  const { refineWorker } = await import("@workfloor/database");
  const original = {
    displayName: "Nova",
    role: "Reviewer",
    instructions: "",
    avatar: 2,
    engine: "cli" as const,
    model: "fixture",
    effort: "high" as const,
  };
  const capabilities = {
    cli: ["fixture"],
    efforts: { "cli/fixture": ["high"] },
    api: [],
    roots: ["default"],
  };
  await db("runners").update({ heartbeat: db.fn.now(), capabilities });
  const [card] = await db("turns")
    .insert({
      projectId: defaultProject,
      engine: "cli",
      model: "fixture",
      message: "inspect",
      status: "answered",
      proposal: {
        title: "Inspect",
        team: [original],
        steps: [{ worker: "Nova", kind: "prompt", prompt: "Check" }],
      },
    })
    .returning("*");
  const edit = {
    id: card.id,
    after: card.id,
    worker: "Nova",
    profile: { ...original, displayName: "Avery", avatar: 4 },
  };
  await assert.rejects(
    refineWorker(db, defaultProject, { ...edit, profile: { ...original, effort: "low" } }),
    WorkflowConflict,
  );
  await refineWorker(db, defaultProject, edit);
  await assert.rejects(refineWorker(db, defaultProject, edit), WorkflowConflict);
  const approve = (id: number) => decide(db, defaultProject, { id, decision: "approve" });
  await assert.rejects(approve(card.id), WorkflowConflict);
  const [before, after] = (await conversation(db, defaultProject)).turns;
  assert.equal(before.proposal!.steps[0].worker, "Nova");
  assert.equal(after.proposal!.steps[0].worker, "Avery");
  assert.equal(await db("runs").first(), undefined);
  assert.equal(await db("runners").where({ displayName: "Avery" }).first(), undefined);
  await db("runners").update({ capabilities: { ...capabilities, cli: [] } });
  await assert.rejects(approve(after.id), WorkflowConflict);
  await db("runners").update({ capabilities });
  const { runId } = await approve(after.id);
  const step = await db("tasks").where({ runId }).first();
  assert.equal(step.identity.avatar, 4);
  assert.equal(step.effort, "high");
  assert.equal(step.review, true);
  assert.equal(step.approvedAt, null);
});
test("runner discovery requires valid auth, restricts catalogs and keeps credentials out of preferences", async (t) => {
  const db = await database(t);
  await db.migrate.latest();
  const { settings } = await import("../apps/runner/src/connections.js");
  const { configuration } = await import("../apps/runner/src/providers.js");
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const dir = await mkdtemp("/tmp/wf-setup-");
  t.after(() => rm(dir, { recursive: true, force: true }));
  const bin = dir + "/cli";
  await writeFile(
    bin,
    `#!/usr/bin/env node
if(process.argv[2]==="auth")process.exit(1);
if(process.argv[2]==="debug")console.log(JSON.stringify({models:[{slug:"listed",visibility:"list",supported_reasoning_levels:[{effort:"high"}]}]}));
`,
    { mode: 0o700 },
  );
  const env = {
    WORKFLOOR_CLAUDE_BIN: bin,
    WORKFLOOR_CODEX_BIN: bin,
    WORKFLOOR_CLI_MODELS: "listed,unlisted",
    WORKFLOOR_CLAUDE_MODELS: "test",
  };
  const config = configuration(dir, env);
  const update = await settings(db, config, env);
  assert.deepEqual(config.capabilities.cli, ["listed"]);
  assert.deepEqual(config.capabilities.efforts?.["cli/listed"], ["high"]);
  assert.deepEqual(config.capabilities.claude, []);
  await assert.rejects(update({ action: "planner", planner: { engine: "claude", model: "test" } }));
  const secret = "private-test-value";
  const calls = t.mock.method(globalThis, "fetch", async (url: URL, options: RequestInit) => {
    assert.equal(String(url), "https://api.openai.com/v1/models");
    assert.equal(new Headers(options.headers).get("Authorization"), "Bearer " + secret);
    return Response.json({ data: [{ id: "example" }] });
  });
  const session = await update({ action: "connect", engine: "api", key: secret });
  assert.ok(!JSON.stringify(session).includes(secret));
  assert.equal(config.capabilities.api.length, 0);
  await assert.rejects(update({ action: "enable", engine: "api", model: "unknown" }));
  await update({ action: "enable", engine: "api", model: "example" });
  await update({ action: "planner", planner: { engine: "api", model: "example" } });
  assert.equal(config.capabilities.planner?.model, "example");
  assert.ok(!JSON.stringify(await db("preferences")).includes(secret));
  assert.equal(calls.mock.callCount(), 1);
  await assert.rejects(update({ action: "disable", engine: "cli", model: "listed" }));
  await assert.rejects(update({ action: "disable", engine: "api", model: "example" }));
  await update({ action: "planner", planner: null });
  await update({ action: "disable", engine: "api", model: "example" });
  assert.deepEqual(config.capabilities.api, []);
  await assert.rejects(update({ action: "planner", planner: { engine: "api", model: "example" } }));
  await update({ action: "enable", engine: "api", model: "example" });
  await update({ action: "planner", planner: { engine: "api", model: "example" } });
  await update({ action: "forget", engine: "api" });
  assert.equal(config.key, undefined);
  assert.equal(config.capabilities.planner, undefined);
});

test("one card can approve five runtimes, with identical worker names isolated between projects", async (t) => {
  const db = await database(t);
  await db.migrate.latest();
  const [second] = await db("projects").insert({ name: "Another team" }).returning("*");
  const capabilities = {
    cli: ["a"],
    api: ["b"],
    claude: ["c"],
    anthropic: ["d"],
    custom: ["org/model:stable"],
    roots: ["default"],
  };
  await db("runners").update({ heartbeat: db.fn.now(), capabilities });
  const team = (["cli", "api", "claude", "anthropic", "custom"] as const).map((engine, i) => ({
    engine,
    model: capabilities[engine][0],
    displayName: "Specialist " + i,
    avatar: i,
    role: "Developer",
    instructions: "Review only",
  }));
  const proposal = {
    title: "Mixed runtimes",
    team,
    steps: team.map((w) => ({ worker: w.displayName, kind: "prompt", prompt: "Inspect", dependsOn: [] })),
  };
  for (const projectId of [defaultProject, second.id]) {
    const [turn] = await db("turns")
      .insert({ projectId, engine: "cli", model: "a", status: "answered", message: "Review", proposal })
      .returning("*");
    const { runId } = await decide(db, projectId, { decision: "approve", id: turn.id });
    const tasks = await db("tasks").where({ runId }).orderBy("step");
    assert.deepEqual(
      tasks.map((step) => step.engine),
      team.map((w) => w.engine),
    );
    assert.ok(tasks.every((s) => s.approvedAt === null && s.status === "queued" && s.review));
  }
  const workers = await db("runners").where({ displayName: "Specialist 0" });
  assert.equal(workers.length, 2);
  assert.notEqual(workers[0].name, workers[1].name);
  await assert.rejects(
    changeTeam(db, defaultProject, { action: "create", profile: team[0] }),
    WorkflowConflict,
  );
});

test("worker check permissions are enforced for manual requests", async (t) => {
  const db = await database(t);
  await db.migrate.latest();
  await db("runners")
    .where({ name: "Nova" })
    .update({ permissions: { checks: false, edits: false } });
  await assert.rejects(enqueue(db, { runner: "Nova", kind: "tests" }), WorkflowConflict);
  assert.equal(await db("runs").first(), undefined);
  assert.ok(await enqueue(db, { runner: "Nova", kind: "overview" }));
});
test("custom API credentials stay in memory and cannot reroute an approved model", async (t) => {
  const db = await database(t);
  await db.migrate.latest();
  const { settings } = await import("../apps/runner/src/connections.js");
  const { configuration } = await import("../apps/runner/src/providers.js");
  const env = { WORKFLOOR_CLAUDE_BIN: "/bin/false", WORKFLOOR_CODEX_BIN: "/bin/false" };
  const config = configuration(process.cwd(), env);
  const id = "vendor/model:fast";
  const update = await settings(db, config, env, async () => [id]);
  const key = "fixture-only-secret";
  const gateway = { name: "Example", base: "https://gateway.example/v1" };
  const connected = await update({ action: "gateway", gateway, key });
  assert.ok(!JSON.stringify(connected).includes(key));
  assert.deepEqual(connected.capabilities.custom, []);
  await assert.rejects(update({ action: "enable", engine: "custom", model: "missing" }));
  await update({ action: "enable", engine: "custom", model: id });
  await update({ action: "planner", planner: { engine: "custom", model: id } });
  assert.equal(config.capabilities.planner?.model, id);
  assert.ok(!JSON.stringify(await db("preferences")).includes(key));
  await update({ action: "forget", engine: "custom" });
  assert.equal(config.gateway, undefined);
  assert.equal(config.capabilities.planner, undefined);
  await assert.rejects(
    update({ action: "gateway", gateway: { ...gateway, base: "https://other.example/v1" }, key }),
  );
  const restart = await settings(db, configuration(process.cwd(), env), env, async () => [id]);
  assert.equal((await restart()).capabilities.planner, undefined);
  assert.equal((await restart({ action: "gateway", gateway, key })).capabilities.planner?.model, id);
});

test("Director consumes aggregate metadata only, uses a separate planner and cannot attach a revision", async (t) => {
  const db = await database(t);
  await db.migrate.latest();
  const lead = { engine: "cli" as const, model: "lead" },
    director = { engine: "api" as const, model: "executive" };
  await db("headquarters").update({
    heartbeat: db.fn.now(),
    capabilities: { planner: lead, cli: ["lead"], api: ["executive"] },
  });
  const profile = (await db("headquarters").first()).lead;
  await db("headquarters").update({ lead: { ...profile, planner: director } });
  await db("turns").insert({
    projectId: defaultProject,
    ...lead,
    message: "private prompt",
    reply: "sensitive",
    status: "answered",
    inputTokens: 31,
    outputTokens: 9,
  });
  await assert.rejects(
    sendMessage(db, null, { ...director, after: 0, message: "revise", targetId: randomUUID() }),
  );
  await assert.rejects(sendMessage(db, null, { ...lead, after: 0, message: "hello" }));
  await sendMessage(db, null, { ...director, after: 0, message: "status" });
  assert.equal(await nextMessage(db, lead), undefined);
  const item = await nextMessage(db, [lead, director]);
  assert.ok(item);
  assert.doesNotMatch(JSON.stringify(item.context), /private prompt|sensitive/);
  assert.equal(item.context.usage?.[0].tokens, "40");
  await assert.rejects(db("turns").whereNull("projectId").update({ proposal: {} }));
  assert.equal((await conversation(db, null)).turns.length, 1);
  assert.equal((await conversation(db, defaultProject)).planner?.model, "lead");
});
test("empty Git workspaces persist, review is final and draft publication requires an accepted GitHub checkpoint", async (t) => {
  const db = await database(t);
  await db.migrate.latest();
  const { configuration } = await import("../apps/runner/src/providers.js");
  const { publish, provision, restore } = await import("../apps/runner/src/workspaces.js");
  const { recordReview } = await import("@workfloor/database");
  const { mkdtemp, rm, writeFile } = await import("node:fs/promises");
  const { execFileSync } = await import("node:child_process");
  const { tmpdir } = await import("node:os");
  const storage = await mkdtemp(tmpdir() + "/hq-");
  t.after(() => rm(storage, { recursive: true, force: true }));
  const config = configuration(process.cwd(), { WORKFLOOR_CHECKPOINTS: storage });
  await assert.rejects(provision(db, config, { name: "Unsafe", source: "github", repository: "../.ssh" }));
  const p = await provision(db, config, { name: "New", source: "empty" });
  assert.equal(p.team.length, 0);
  assert.equal(p.lead.displayName, "Alex");
  const restarted = configuration(process.cwd(), { WORKFLOOR_CHECKPOINTS: storage });
  await restore(db, restarted);
  assert.equal(restarted.roots.get(p.workspace), config.roots.get(p.workspace));
  const run = await enqueue(db, { runner: "Nova", kind: "overview" });
  await assert.rejects(recordReview(db, run.runId, 1, "accepted"));
  const owner = randomUUID();
  await claim(db, "Nova", owner);
  await finish(db, "Nova", owner, run.id, completed);
  const cwd = storage + "/" + run.id;
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@localhost", ...args], {
      cwd,
      encoding: "utf8",
    }).trimEnd();
  execFileSync("git", ["clone", "-q", config.roots.get(p.workspace)!, cwd]);
  const base = git("rev-parse", "HEAD");
  await writeFile(cwd + "/review.ts", "export const n=1;\n");
  git("add", "review.ts");
  git("commit", "-qm", "test");
  const commit = git("rev-parse", "HEAD");
  const repository = "example/test";
  const request = { id: run.id, commit, repository, confirm: true as const };
  const receipt = "https://github.com/example/test/pull/17";
  let calls = 0;
  const send = async () => {
    calls++;
    return receipt;
  };
  await assert.rejects(publish(db, config, request, send));
  await db("runs").where({ id: run.runId }).update({ projectId: p.id, workspace: p.workspace });
  await db("projects").where({ id: p.id }).update({ repository, source: "github" });
  await db("tasks")
    .where({ id: run.id })
    .update({
      kind: "prompt",
      approvedAt: db.fn.now(),
      checkpoint: { base, commit, folder: run.id },
      files: ["review.ts"],
      output: git("diff", base, commit),
    });
  config.capabilities.publishing = true;
  await assert.rejects(publish(db, config, request, send));
  const [verification] = await db("verifications")
    .insert({ taskId: run.id, kind: "tests", commit, image: "fixture", status: "running" })
    .returning("*");
  await assert.rejects(recordReview(db, run.runId, 1, "accepted"), WorkflowConflict);
  await db("verifications").where({ id: verification.id }).update({ status: "failed", output: "fixture" });
  await recordReview(db, run.runId, 1, "accepted");
  await assert.rejects(recordReview(db, run.runId, 1, "discarded"));
  await assert.rejects(publish(db, config, { ...request, repository: "other/project" }, send));
  await assert.rejects(publish(db, config, { ...request, commit: base }, send));
  await db("tasks").where({ id: run.id }).update({ output: "truncated" });
  await assert.rejects(publish(db, config, request, send));
  await db("tasks")
    .where({ id: run.id })
    .update({ output: git("diff", base, commit) });
  assert.equal(
    (
      await publish(db, config, request, async (options) => {
        assert.match(options.description, /tests · failed/);
        return send();
      })
    ).url,
    receipt,
  );
  assert.equal((await publish(db, config, request, send)).url, receipt);
  assert.equal(calls, 1);
});
test("planning does not require a worker and editing a shared legacy membership is project-local", async (t) => {
  const db = await database(t);
  await db.migrate.latest();
  const { configureProfile, editMember } = await import("@workfloor/database");
  const [p] = await db("projects")
    .insert({ name: "Lead only", workspace: "default", team: [] })
    .returning("*");
  const planner = { engine: "api" as const, model: "example" };
  const capabilities = { api: ["example"], cli: [], roots: ["default"], planner };
  await db("headquarters").update({ capabilities, heartbeat: db.fn.now() });
  assert.deepEqual((await snapshot(db)).online, []);
  await sendMessage(db, p.id, { ...planner, after: 0, message: "Begin" });
  assert.equal((await nextMessage(db, planner))?.turn.projectId, p.id);
  await assert.rejects(changeTeam(db, p.id, { action: "add", worker: "Nova" }), WorkflowConflict);
  await db("projects")
    .where({ id: p.id })
    .update({ team: ["Nova"] });
  const profile = { ...planner, displayName: "Expert", role: "Analyst", avatar: 0, instructions: "" };
  await assert.rejects(configureProfile(db, "Nova", profile), WorkflowConflict);
  const fork = await editMember(db, p.id, "Nova", profile);
  assert.notEqual(fork.name, "Nova");
  assert.deepEqual((await db("projects").where({ id: p.id }).first()).team, [fork.name]);
  assert.equal((await db("runners").where({ name: "Nova" }).first()).displayName, "Nova");
  await db("headquarters").update({ heartbeat: null });
  assert.equal((await conversation(db, p.id)).planner, undefined);
});
