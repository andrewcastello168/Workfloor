import type { Knex } from "knex";
import {
  actions,
  revisionSchema,
  isFinished,
  type Project,
  type Run,
  type TaskDetail,
  type Turn,
  type RevisionTarget,
} from "@workfloor/shared";
import { reconcile } from "./graph";
import { WorkflowConflict } from "./workflows";
import { resolveTeam } from "./proposals";

export async function readTarget(tx: Knex, project: Project, id: string): Promise<RevisionTarget> {
  const run: Run | undefined = await tx("runs").where({ projectId: project.id, id }).first();
  if (!run || isFinished(run.status))
    throw new WorkflowConflict("This run is no longer active. Choose another run.");
  const tasks = await tx("tasks")
    .where({ runId: id })
    .orderBy("step")
    .select(
      "step",
      "runner",
      "kind",
      "status",
      "dependsOn",
      "prompt",
      "engine",
      "model",
      "files",
      "retired",
      "review",
      "includePrevious",
    );
  const team = await tx("runners")
    .whereIn("name", project.team)
    .orderBy("name")
    .select("name", "displayName", "role", "engine", "model");
  return { id, version: run.version, title: run.title, tasks, team };
}

// Project and proposal have already been locked. Lock the run before validating
// task state so a runner cannot claim a step while it is being reassigned.
export async function revise(tx: Knex, project: Project, turn: Turn) {
  const target = turn.target!;
  const revision = revisionSchema.parse(turn.revision);
  const conflict = new WorkflowConflict("Execution changed. Request a fresh revision before approving.");
  const run: Run | undefined = await tx("runs")
    .where({ id: target.id, projectId: project.id })
    .forUpdate()
    .first();
  if (!run || isFinished(run.status) || run.version !== target.version) throw conflict;
  const before = await readTarget(tx, project, run.id);
  if (
    before.team.length !== target.team.length ||
    before.team.some((w, i) => w.name !== target.team[i].name || w.displayName !== target.team[i].displayName)
  )
    throw conflict;
  const { targets, profiles } = await resolveTeam(tx, project, revision.team);
  const original: TaskDetail[] = await tx("tasks").where({ runId: run.id }).orderBy("step");
  let count = original.length;
  for (const { step, task } of [...revision.changes].sort((a, b) => a.step - b.step)) {
    const old = original[step - 1];
    if (old && (old.status !== "queued" || old.retired || target.tasks[step - 1]?.status !== "queued"))
      throw conflict;
    if (!old && (!task || step !== ++count))
      throw new WorkflowConflict("Additional tasks must follow the existing step numbers.");
    if (!task) {
      await tx("tasks")
        .where({ id: old.id })
        .update({ retired: true, status: "cancelled", finishedAt: tx.fn.now() });
      continue;
    }
    const { worker, ...fields } = task;
    const runner = targets.get(worker)!;
    const profile = profiles.get(runner)!;
    const ai = task.kind === "prompt";
    const data = {
      ...fields,
      runner,
      files: task.files ?? [],
      title: actions[task.kind],
      engine: ai ? profile.engine : "local",
      model: ai ? profile.model : null,
      instructions: ai ? [profile.role, profile.instructions].filter(Boolean).join("\n") : "",
      approvedAt: null,
      feedback: "",
      review: ai || task.review,
    };
    if (old) await tx("tasks").where({ id: old.id }).update(data);
    else await tx("tasks").insert({ ...data, runId: run.id, step });
  }
  const steps: TaskDetail[] = await tx("tasks").where({ runId: run.id }).orderBy("step");
  const kept = steps.filter((s) => !s.retired);
  if (
    !kept.length ||
    kept.some(
      (t) =>
        t.status === "queued" &&
        t.dependsOn.some(
          (n) =>
            !steps[n - 1] || steps[n - 1].retired || ["failed", "cancelled"].includes(steps[n - 1].status),
        ),
    )
  )
    throw new WorkflowConflict("Resolve affected dependencies explicitly. The previous plan is unchanged.");
  for (const name of revision.remove) {
    const member = before.team.find((w) => w.displayName === name);
    if (!member) throw conflict;
    const pending = await tx("tasks")
      .join("runs", "runs.id", "tasks.runId")
      .where({ "runs.projectId": project.id, runner: member.name, "tasks.status": "queued" })
      .first();
    if (pending)
      throw new WorkflowConflict(
        "Reassign or explicitly cancel each unfinished assignment first. Active work may finish.",
      );
    project.team = project.team.filter((id) => id !== member.name);
  }
  if (!project.team.length) throw new WorkflowConflict("Keep at least one member.");
  await tx("projects").where({ id: project.id }).update({ team: project.team });
  const version = run.version + 1;
  await tx("runs").where({ id: run.id }).update({ version, total: kept.length });
  const after = await readTarget(tx, project, run.id);
  await tx("revisions").insert({ runId: run.id, version, turnId: turn.id, before, after });
  await reconcile(tx, run, run.pauseRequested || run.status === "paused");
  return run.id;
}
