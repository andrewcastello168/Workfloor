#!/usr/bin/env node
// Deterministic CLI contract test. No model or network.
import { readFileSync } from "node:fs";
const request = JSON.parse(readFileSync(0, "utf8").trim().split("\n").at(-1)!);
const refine = request.message === "Use Git instead";
const answer = request.target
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
