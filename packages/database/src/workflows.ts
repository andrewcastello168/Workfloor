import { reconcile } from "./graph";
import type { Knex } from "knex";
import {
  actions,
  available,
  allowed,
  prerequisites,
  defaultProject,
  finished,
  isFinished,
  templates,
  type Run,
  type TaskInput,
  type RunInput,
  type Intervention,
  type RunStatus,
  type Worker,
  type WorkerInput,
  type TaskDetail,
  type Project,
} from "@workfloor/shared";

export class WorkflowConflict extends Error {}

export function listRuns(db: Knex) {
  return db("runs")
    .join("tasks", function () {
      this.on("tasks.runId", "runs.id").andOn("tasks.step", "runs.step");
    })
    .select("runs.*", "tasks.runner", "tasks.kind")
    .orderBy("runs.createdAt", "desc")
    .orderBy("runs.id", "desc");
}

export async function details(db: Knex, id: string) {
  return db.transaction(
    async (tx) => {
      const run = await listRuns(tx).where("runs.id", id).first();
      if (!run) return;
      const steps = await tx("tasks").where({ runId: id }).orderBy("step");
      const events = await tx("interventions").where({ runId: id }).orderBy("id");
      const verifications = await tx("verifications")
        .whereIn(
          "taskId",
          steps.map((s) => s.id),
        )
        .orderBy("id", "desc");
      return { ...run, steps, events, verifications };
    },
    { isolationLevel: "repeatable read", readOnly: true },
  );
}

export async function createRun(db: Knex, input: RunInput, profiles = new Map<string, WorkerInput>()) {
  return db.transaction(async (tx) => {
    const project: Project | undefined = await tx("projects")
      .where({ id: input.projectId })
      .forShare()
      .first();
    if (!project || project.archived) throw new WorkflowConflict("Select an active project.");
    const workers: (Worker & { instructions: string })[] = await tx("runners");
    const steps = input.steps.map((s, index) => {
      const worker = workers.find((w) => w.name === s.runner);
      if (!worker || !project.team.includes(s.runner))
        throw new WorkflowConflict("Choose a member of the project team.");
      const execution = profiles.get(worker.name) ?? worker;
      if (!allowed(execution, s)) throw new WorkflowConflict("This worker lacks the requested permissions.");
      const ai = s.kind === "prompt";
      if (
        ai &&
        (execution.engine === "local" ||
          !execution.model ||
          (!profiles.has(worker.name) && !available(worker.capabilities, execution)))
      )
        throw new WorkflowConflict("Configure this worker with a supported CLI or API model first.");
      return {
        ...s,
        identity: { displayName: execution.displayName, role: execution.role, avatar: execution.avatar },
        effort: ai ? (execution.effort ?? null) : null,
        dependsOn: prerequisites(s, index),
        files: s.files ?? [],
        step: index + 1,
        title: input.steps.length === 1 ? input.title : actions[s.kind],
        review: ai || s.review,
        engine: ai ? execution.engine : "local",
        model: ai ? execution.model : null,
        instructions: ai ? [execution.role, execution.instructions].filter(Boolean).join("\n") : "",
      };
    });
    const [run] = await tx("runs")
      .insert({
        projectId: project.id,
        title: input.title,
        workspace: project.workspace,
        total: steps.length,
        status: steps[0].review ? "review" : "queued",
      })
      .returning("*");
    const tasks = await tx("tasks")
      .insert(steps.map((step) => ({ ...step, runId: run.id })))
      .returning("*");
    await reconcile(tx, run);
    return {
      ...(await listRuns(tx).where("runs.id", run.id).first()),
      steps: tasks.sort((a, b) => a.step - b.step),
      events: [],
    };
  });
}

export async function enqueue(db: Knex, input: TaskInput) {
  const run = await createRun(db, {
    projectId: input.projectId ?? defaultProject,
    title: input.title ?? templates[input.kind],
    steps: [{ runner: input.runner, kind: input.kind, prompt: "", includePrevious: false, review: false }],
  });
  return run.steps[0] as TaskDetail;
}

export async function updateRun(
  tx: Knex,
  id: string,
  status: RunStatus,
  step: number,
  pauseRequested = false,
) {
  await tx("runs")
    .where({ id })
    .update({ status, step, pauseRequested, updatedAt: tx.raw("clock_timestamp()") });
}

export async function stopPending(tx: Knex, runId: string) {
  await tx("tasks")
    .where({ runId, status: "queued" })
    .update({ status: "cancelled", finishedAt: tx.fn.now() });
}

export async function intervene(db: Knex, id: string, decision: Intervention) {
  await db.transaction(async (tx) => {
    const run: Run | undefined = await tx("runs").where({ id }).forUpdate().first();
    const { step, action, note } = decision;
    const conflict = new WorkflowConflict("Run changed. Review its current step before acting.");
    if (!run || isFinished(run.status) || step !== run.step || (decision.version ?? 1) !== run.version)
      throw conflict;
    const task = await tx("tasks").where({ runId: id, step }).first();
    switch (action) {
      case "approve":
        if (run.status !== "review") throw conflict;
        await tx("tasks").where({ id: task.id }).update({ approvedAt: tx.fn.now(), feedback: note });
        await reconcile(tx, run);
        break;
      case "reject":
      case "cancel":
        if (action === "reject" && run.status !== "review") throw conflict;
        await stopPending(tx, id);
        await tx("tasks")
          .where({ runId: id, status: "running" })
          .update({ status: "cancelled", finishedAt: tx.fn.now() });
        await updateRun(tx, id, "cancelled", step);
        break;
      case "pause":
        if (run.status === "queued") await updateRun(tx, id, "paused", step);
        else if (run.status === "running" && !run.pauseRequested && run.completed + 1 < run.total)
          await updateRun(tx, id, "running", step, true);
        else throw conflict;
        break;
      case "resume":
        if ((run.status === "running" && run.pauseRequested) || run.status === "paused")
          await reconcile(tx, run, false);
        else throw conflict;
    }
    await tx("interventions").insert({ runId: id, step, action, note, version: run.version });
  });
}

export async function archiveProject(db: Knex, id: string, archived: boolean) {
  return db.transaction(async (tx) => {
    const project = await tx("projects").where({ id }).forUpdate().first();
    if (!project || id === defaultProject) throw new WorkflowConflict("The default project stays available.");
    if (
      archived &&
      (await tx("runs")
        .where({ projectId: id })
        .whereNotIn("status", [...finished])
        .first())
    )
      throw new WorkflowConflict("Finish or cancel active runs before archiving.");
    const [result] = await tx("projects").where({ id }).update({ archived }).returning("*");
    return result;
  });
}

export function usage(db: Knex, projectId: string) {
  return db("tasks as t")
    .join("runs as r", "r.id", "t.runId")
    .where("r.projectId", projectId)
    .whereNotNull("t.startedAt")
    .whereNotNull("t.finishedAt")
    .groupBy("t.runner", "t.engine", "t.model")
    .orderBy("t.runner")
    .select(
      "t.runner",
      "t.engine",
      "t.model",
      db.raw(`
    count(*)::int as attempts,
    count(*) filter(where t.status='completed')::int as completed,
    count(*) filter(where t.status='failed')::int as failed,
    round(sum(extract(epoch from (t."finishedAt"-t."startedAt"))*1000))::float as milliseconds,
    sum(t."inputTokens")::float as "inputTokens",sum(t."outputTokens")::float as "outputTokens",
    count(t."inputTokens")::int as metered`),
    );
}

export async function recordReview(db: Knex, id: string, version: number, outcome: "accepted" | "discarded") {
  return db.transaction(async (tx) => {
    const [run] = await tx("runs")
      .where({ id, status: "completed", version })
      .whereNull("outcome")
      .update({ outcome })
      .returning("*");
    if (!run)
      throw new WorkflowConflict("Only a completed, unreviewed version can be accepted or discarded.");
    if (
      await tx("verifications")
        .whereIn("taskId", tx("tasks").where({ runId: id }).select("id"))
        .where({ status: "running" })
        .first()
    )
      throw new WorkflowConflict("Wait for checkpoint checks to finish before deciding.");
    await tx("interventions").insert({
      runId: id,
      version,
      step: run.step,
      action: outcome,
      note: "Source files and checkpoints retained.",
    });
    return run;
  });
}
