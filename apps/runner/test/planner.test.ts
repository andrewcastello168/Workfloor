import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolveAnswer } from "../src/planner";

const first = { id: randomUUID(), title: "Shop", version: 1, team: [], tasks: [] };
const second = { ...first, id: randomUUID(), title: "Admin", version: 3 };
const revision = {
  team: [],
  remove: [],
  changes: [{ step: 2, task: null }],
  impact: "Remove notifications",
  rework: "None",
};
const question = { reply: "Which app?", proposal: null };
const change = { ...question, reply: "Update Admin", revision, targetId: second.id };
const plan = {
  title: "Separate check",
  team: [
    { displayName: "Nova", role: "Researcher", avatar: 1, engine: "local", model: null, instructions: "" },
  ],
  steps: [{ worker: "Nova", kind: "git" }],
};
const answer = (value: unknown) => resolveAnswer(JSON.stringify(value), [first, second], null, false);

test("the planner can ask, propose separate work or select one snapshot in the same chat", () => {
  assert.equal(answer(question).target, null);
  assert.equal(answer({ ...question, proposal: plan }).target, null);
  assert.equal(answer(change).target, second);
  assert.equal(resolveAnswer(JSON.stringify(change), [second], second, false).target, second);
});

test("missing, foreign and conflicting planner targets fail closed", () => {
  assert.throws(() => answer({ ...change, targetId: undefined }));
  assert.throws(() => answer({ ...change, targetId: randomUUID() }));
  assert.throws(() => answer({ ...change, proposal: plan }));
  assert.throws(() => answer({ ...question, targetId: first.id }));
  assert.throws(() => resolveAnswer(JSON.stringify(change), [first, second], first, false));
});
