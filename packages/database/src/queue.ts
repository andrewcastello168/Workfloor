import type { Knex } from "knex";
import type { Capabilities, Runner, TaskDetail, Run } from "@workfloor/shared";
import { reconcile } from "./graph";

export const expired = "now() - interval '15 seconds'";
// The local runner can plan before the first project worker is assigned.
// During upgrades an existing leased worker can still report capabilities.
export async function liveCapabilities(db: Knex): Promise<Capabilities | undefined> {
  const live = await db("headquarters")
    .where({ id: 1 })
    .whereRaw("heartbeat > " + expired)
    .first("capabilities");
  if (live) return live.capabilities;
  return (
    await db("runners")
      .whereRaw("heartbeat > " + expired)
      .orderBy("heartbeat", "desc")
      .first("capabilities")
  )?.capabilities;
}
export interface Job extends TaskDetail {
  workspace: string;
  previous: string;
}
export interface Result {
  status: "completed" | "failed";
  output: string;
  inputTokens?: number;
  outputTokens?: number;
  checkpoint?: TaskDetail["checkpoint"];
}

// Always lock a workstation before a run, then its tasks. Interventions only lock
// the run and its tasks. A late result cannot cross an ownership change.
async function recover(tx: Knex, runner: Runner) {
  const stale = await tx("tasks").where({ runner, status: "running" }).first();
  if (!stale) return;
  const run = await tx("runs").where({ id: stale.runId }).forUpdate().first();
  if (
    !["running", "review"].includes(run.status) ||
    !(await tx("tasks").where({ id: stale.id, status: "running" }).first())
  )
    return;
  // Never automatically repeat a possibly billable request.
  if (stale.engine !== "local") {
    await tx("tasks").where({ id: stale.id }).update({
      status: "failed",
      finishedAt: tx.fn.now(),
      output: "Lost connection to the runner. Check provider history before retrying.",
    });
    await reconcile(tx, run);
  } else {
    await tx("tasks").where({ id: stale.id }).update({ status: "queued", startedAt: null });
    await reconcile(tx, run);
  }
}

export async function claim(
  db: Knex,
  runner: Runner,
  owner: string,
  capabilities?: Capabilities,
): Promise<Job | undefined> {
  return db.transaction(async (tx) => {
    const slot = await tx("runners")
      .where({ name: runner })
      .forUpdate()
      .where((q) =>
        q
          .whereNull("owner")
          .orWhere("owner", owner)
          .orWhereRaw("heartbeat <= " + expired),
      )
      .first();
    if (!slot) return;
    await tx("runners")
      .where({ name: runner })
      .update({ owner, heartbeat: tx.fn.now(), ...(capabilities ? { capabilities } : {}) });
    if (slot.owner !== owner) await recover(tx, runner);
    const run = await tx("runs")
      .join("tasks", function () {
        this.on("tasks.runId", "runs.id");
      })
      .whereIn("runs.status", ["queued", "running", "review"])
      .where({ "runs.pauseRequested": false, "tasks.status": "queued", "tasks.runner": runner })
      .whereRaw('(NOT tasks.review OR tasks."approvedAt" IS NOT NULL)')
      .whereRaw(
        `not exists(select 1 from tasks d where d."runId"=runs.id and d.step=any(tasks."dependsOn") and d.status<>'completed')`,
      )
      .select("runs.*", "tasks.id as taskId")
      .orderBy("runs.createdAt")
      .orderBy("runs.id")
      .orderBy("tasks.step")
      .forUpdate("runs")
      .skipLocked()
      .first();
    if (!run) return;
    const [claimed] = await tx("tasks")
      .where({ id: run.taskId, status: "queued" })
      .update({ status: "running", startedAt: tx.fn.now() })
      .returning("*");
    if (!claimed) return;
    await reconcile(tx, run);
    const previous = claimed.includePrevious
      ? await tx("tasks")
          .where({ runId: run.id, step: claimed.step - 1 })
          .first("output")
      : null;
    return { ...claimed, workspace: run.workspace, previous: previous?.output ?? "" };
  });
}

export async function finish(db: Knex, runner: Runner, owner: string, id: string, result: Result) {
  return db.transaction(async (tx) => {
    if (!(await tx("runners").where({ name: runner, owner }).forUpdate().first())) return 0;
    const task = await tx("tasks").where({ id, runner, status: "running" }).first();
    if (!task) return 0;
    const run: Run = await tx("runs").where({ id: task.runId }).forUpdate().first();
    if (!["running", "review"].includes(run.status)) return 0;
    const written = await tx("tasks")
      .where({ id, status: "running" })
      .update({ ...result, output: result.output.replaceAll("\0", "\uFFFD"), finishedAt: tx.fn.now() });
    if (!written) return 0;
    await reconcile(tx, run);
    return 1;
  });
}

export async function heartbeat(db: Knex, runner: Runner, owner: string, id: string) {
  const owns = await db("runners").where({ name: runner, owner }).update({ heartbeat: db.fn.now() });
  return Boolean(owns && (await db("tasks").where({ id, runner, status: "running" }).first("id")));
}

export async function release(db: Knex, owner: string) {
  await db("runners").where({ owner }).update({ owner: null, heartbeat: null });
}
