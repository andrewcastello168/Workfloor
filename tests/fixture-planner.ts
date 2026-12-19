#!/usr/bin/env node
// Test-only Codex JSONL subprocess. No network or credentials.
import { readFileSync } from "node:fs";
const request = readFileSync(0, "utf8");
const answer = request.includes("fixture unclear")
  ? "Which sign-in method do you prefer?"
  : "Inspect the workspace first.";
console.log(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: answer } }));
console.log(JSON.stringify({ type: "turn.completed" }));
