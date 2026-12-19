import type { Knex } from "knex";
import type { Capabilities, Runner, TaskDetail, Run } from "@workfloor/shared";
import { stopPending, updateRun } from "./workflows";

export const expired = "now() - interval '15 seconds'";
export interface Job extends TaskDetail {
  workspace: string;
  previous: string;
}
export interface Result {
  status: "completed" | "failed";
  output: string;
  inputTokens?: number;
  outputTokens?: number;
}

// Always lock a workstation before a run, then its tasks. Interventions only lock
// the run and its tasks. A late result cannot cross an ownership change.
async function recover(tx: Knex, runner: Runner) {
  const stale = await tx("tasks").where({ runner, status: "running" }).first();
  if (!stale) return;
  const run = await tx("runs").where({ id: stale.runId }).forUpdate().first();
  if (run.status !== "running" || run.step !== stale.step) return;
  // Never automatically repeat a possibly billable request.
  if (stale.engine !== "local") {
    await tx("tasks")
      .where({ id: stale.id })
      .update({
        status: "failed",
        finishedAt: tx.fn.now(),
        output: "Lost connection to the runner. Check provider history before retrying.",
      });
    await stopPending(tx, run.id);
    await updateRun(tx, run.id, "failed", run.step);
  } else {
    await tx("tasks").where({ id: stale.id }).update({ status: "queued", startedAt: null });
    await updateRun(tx, run.id, run.pauseRequested ? "paused" : "queued", run.step);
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
        this.on("tasks.runId", "runs.id").andOn("tasks.step", "runs.step");
      })
      .where({ "runs.status": "queued", "tasks.status": "queued", "tasks.runner": runner })
      .select("runs.*", "tasks.id as taskId")
      .orderBy("runs.createdAt")
      .orderBy("runs.id")
      .forUpdate("runs")
      .skipLocked()
      .first();
    if (!run) return;
    const [claimed] = await tx("tasks")
      .where({ id: run.taskId })
      .update({ status: "running", startedAt: tx.fn.now() })
      .returning("*");
    await updateRun(tx, run.id, "running", run.step, run.pauseRequested);
    const previous = claimed.includePrevious
      ? await tx("tasks")
          .where({ runId: run.id, step: run.step - 1 })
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
    if (run.status !== "running" || run.step !== task.step) return 0;
    await tx("tasks")
      .where({ id })
      .update({ ...result, output: result.output.replaceAll("\0", "\uFFFD"), finishedAt: tx.fn.now() });
    if (result.status === "failed" || run.total === run.step) {
      await stopPending(tx, run.id);
      await updateRun(tx, run.id, result.status, run.step);
    } else {
      const next = await tx("tasks")
        .where({ runId: run.id, step: run.step + 1 })
        .first();
      await updateRun(
        tx,
        run.id,
        run.pauseRequested ? "paused" : next.review ? "review" : "queued",
        next.step,
      );
    }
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
