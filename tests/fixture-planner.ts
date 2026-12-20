#!/usr/bin/env node
// Deterministic CLI contract test. No model or network.
import { readFileSync } from "node:fs";
if (process.argv[2] === "login" && process.argv[3] === "status") process.exit(0);
if (process.argv[2] === "debug") {
  console.log(
    JSON.stringify({
      models: process.env.WF_FIXTURE_MODELS?.split(",").map((slug) => ({ slug, visibility: "list" })) ?? [],
    }),
  );
  process.exit(0);
}
const raw = readFileSync(0, "utf8");
const request = JSON.parse(raw.trim().split("\n").at(-1)!);

const refine = request.message === "Use Git instead";
const active = request.activeRuns ?? [];
const selected =
  request.target ??
  (active.length === 1 ? active[0] : active.find((r: { title: string }) => r.title === request.message));
function respond() {
  if (request.director) return "Director fixture received " + request.projects.length + " projects.";
  if (request.message === "What happens next?")
    return { reply: "Waiting for your approval.", proposal: null };
  if (request.message === "Transfer to Atlas" && active.length > 1)
    return {
      reply: "Which run? " + active.map((r: { title: string }) => r.title).join(" or "),
      proposal: null,
    };
  if (request.message === "Continue the previous work" && !request.lastCompleted)
    throw Error("No completed context");
  if (request.message === "Customer app" && request.history.at(-1)?.message !== "Transfer to Atlas")
    throw Error("Missing clarification context");
  return Array.isArray(request)
    ? { files: [{ path: "example.ts", content: "export const count = 2;\n" }] }
    : request.message === "fixture coding"
      ? {
          reply: "Make an isolated edit.",
          proposal: {
            title: "Update example",
            team: [
              {
                displayName: "Developer",
                role: "Engineer",
                avatar: 2,
                instructions: "",
                engine: "cli",
                model: request.models.cli[0],
                permissions: { checks: false, edits: true },
              },
            ],
            steps: [
              { worker: "Developer", kind: "prompt", prompt: "Set the count to two.", files: ["example.ts"] },
            ],
          },
        }
      : selected && request.message !== "Start a separate check"
        ? {
            reply: "Transfer the check to Atlas.",
            targetId: selected.id,
            proposal: null,
            revision: {
              team: [
                {
                  displayName: "Atlas",
                  role: "Engineer",
                  avatar: 1,
                  engine: "local",
                  model: null,
                  instructions: "",
                },
              ],
              remove: [],
              changes: [{ step: 1, task: { worker: "Atlas", kind: "git", review: true, dependsOn: [] } }],
              impact: "Transfer queued work",
              rework: "None",
            },
          }
        : request.message === "fixture unclear"
          ? { reply: "Which sign-in method do you prefer?", proposal: null }
          : {
              reply: refine ? "Revised check" : "Start with the structure.",
              proposal: {
                title:
                  request.message === "Continue the previous work"
                    ? "Follow-up to " + request.lastCompleted.title
                    : "Project inspection",
                team: [
                  {
                    displayName: "Sage",
                    role: "Researcher",
                    avatar: 3,
                    engine: "local",
                    model: null,
                    instructions: "",
                  },
                ],
                steps: [{ worker: "Sage", kind: refine ? "git" : "overview" }],
              },
            };
}
const answer = respond();
console.log(
  JSON.stringify({
    type: "item.completed",
    item: { type: "agent_message", text: typeof answer === "string" ? answer : JSON.stringify(answer) },
  }),
);
console.log(JSON.stringify({ type: "turn.completed" }));
