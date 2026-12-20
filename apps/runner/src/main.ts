import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import {
  expireRequests,
  claim,
  connect,
  finish,
  heartbeat,
  release,
  repoRoot,
  type Job,
} from "@workfloor/database";
import { type Runner } from "@workfloor/shared";
import { managed } from "./workspaces";
import { code } from "./coding";
import { execute, isolatedCheck } from "./execute";
import { configuration, promptJob } from "./providers";

import { startControl } from "./connections";
import { plan } from "./planner";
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
    if (job.kind === "prompt" && job.files.length) return await code(job, config, abort.signal);
    if (job.kind === "prompt") return await promptJob(job, config, abort.signal);
    if (managed(job.workspace) && (job.kind === "types" || job.kind === "tests")) {
      return await isolatedCheck(root, job.kind, abort.signal);
    }
    return await execute(root, job.kind, abort.signal);
  } finally {
    clearInterval(timer);
  }
}

const desks = new Map<Runner, Promise<void>>();
let assigned = new Set<Runner>();
async function work(runner: Runner) {
  let owner = randomUUID();
  while (!stopping && assigned.has(runner)) {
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
async function discover() {
  while (!stopping) {
    try {
      await db("headquarters")
        .where({ id: 1 })
        .update({ heartbeat: db.fn.now(), capabilities: config.capabilities });
      await expireRequests(db);
      const projects: { team: string[] }[] = await db("projects").where({ archived: false }).select("team");
      const draining: string[] = await db("tasks").where({ status: "running" }).pluck("runner");
      assigned = new Set([...draining, ...projects.flatMap((p) => p.team)]);
      for (const id of assigned)
        if (!desks.has(id)) {
          desks.set(
            id,
            work(id)
              .catch(() => console.error("Desk disconnected", id))
              .finally(() => {
                desks.delete(id);
              }),
          );
        }
    } catch {
      console.error("Unable to load project teams.");
    }
    await delay(1000);
  }
  await Promise.all(desks.values());
}
async function start() {
  const server = await startControl(db, config);
  try {
    await Promise.all([discover(), plan(db, config, () => stopping)]);
  } finally {
    server.close();
  }
}
void start()
  .catch(() => {
    console.error(
      "Runner setup failed. Check migrations, runtime configuration and other running instances.",
    );
    process.exitCode = 1;
  })
  .finally(() => db.destroy());
