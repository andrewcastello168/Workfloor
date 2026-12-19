#!/usr/bin/env node
// Deterministic CLI contract test. No model or network.
import { readFileSync } from "node:fs";
const raw = readFileSync(0, "utf8");
const request = JSON.parse(raw.trim().split("\n").at(-1)!);

const refine = request.message === "Use Git instead";
const answer = Array.isArray(request)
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
            },
          ],
          steps: [
            { worker: "Developer", kind: "prompt", prompt: "Set the count to two.", files: ["example.ts"] },
          ],
        },
      }
    : request.target
      ? {
          reply: "Transfer the check to Atlas.",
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
              title: "Project inspection",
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
console.log(
  JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: JSON.stringify(answer) } }),
);
console.log(JSON.stringify({ type: "turn.completed" }));
