import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { claim, connect, finish, heartbeat, release, repoRoot, type Job } from "@workfloor/database";
import { runners, type Runner } from "@workfloor/shared";
import { execute } from "./execute";
import { configuration, promptJob } from "./providers";

const db = connect();
const config = configuration(process.env.WORKFLOOR_ROOT || repoRoot, process.env);
let stopping = false;
process.on("SIGTERM", () => {
  stopping = true;
});
process.on("SIGINT", () => {
  stopping = true;
});

async function processJob(job: Job, owner: string) {
  const abort = new AbortController();
  const timer = setInterval(async () => {
    try {
      if (!(await heartbeat(db, job.runner, owner, job.id))) abort.abort();
    } catch {
      abort.abort();
    }
  }, 1500);
  try {
    const root = config.roots.get(job.workspace);
    if (!root) return { status: "failed" as const, output: "Workspace unavailable on this runner." };
    if (job.kind === "prompt") return await promptJob(job, config, abort.signal);
    return await execute(root, job.kind, abort.signal);
  } finally {
    clearInterval(timer);
  }
}

async function work(runner: Runner) {
  let owner = randomUUID();
  while (!stopping) {
    try {
      const job = await claim(db, runner, owner, config.capabilities);
      if (!job) {
        await delay(750);
        continue;
      }
      console.log(runner, job.id, job.kind);
      const result = await processJob(job, owner);
      await finish(db, runner, owner, job.id, result);
    } catch (error) {
      console.error(runner, "Queue unavailable", error instanceof Error ? error.name : "unknown");
      owner = randomUUID();
      await delay(3000);
    }
  }
  await release(db, owner);
}

console.log("Local execution ready for", config.roots.size, "workspace(s)");
void Promise.all(runners.map(work)).finally(() => db.destroy());
