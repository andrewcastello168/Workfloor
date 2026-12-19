import type { Knex } from "knex";
import {
  actions,
  allowed,
  finished,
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

// Snapshot current work while the runner claims a message. Release all locks
// before calling a provider. Approval checks the selected run again.
export async function activeTargets(tx: Knex, project: Project, id?: string) {
  const query = tx("runs")
    .where({ projectId: project.id })
    .whereNotIn("status", [...finished])
    .orderBy("id")
    .select("id", "version", "title", "status")
    .forShare();
  if (id) query.where({ id });
  const runs: Pick<Run, "id" | "version" | "title" | "status">[] = await query;
  if (!runs.length) return [];
  const tasks: (RevisionTarget["tasks"][number] & { runId: string })[] = await tx("tasks")
    .whereIn(
      "runId",
      runs.map((run) => run.id),
    )
    .orderBy("step")
    .select(
      "runId",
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
  const team: RevisionTarget["team"] = await tx("runners")
    .whereIn("name", project.team)
    .orderBy("name")
    .select("name", "displayName", "role", "engine", "model");
  const grouped = new Map<string, RevisionTarget["tasks"]>();
  for (const { runId, ...task } of tasks) {
    const steps = grouped.get(runId) ?? [];
    steps.push(task);
    grouped.set(runId, steps);
  }
  return runs.map((run) => ({ ...run, tasks: grouped.get(run.id) ?? [], team }));
}

export async function readTarget(tx: Knex, project: Project, id: string): Promise<RevisionTarget> {
  const [run] = await activeTargets(tx, project, id);
  if (!run) throw new WorkflowConflict("This run is no longer active. Send a follow-up instead.");
  return run;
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
    if (!allowed(profile, task)) throw new WorkflowConflict("Check the assigned permissions.");
    const ai = task.kind === "prompt";
    const data = {
      ...fields,
      identity: { displayName: profile.displayName, role: profile.role, avatar: profile.avatar },
      effort: ai ? (profile.effort ?? null) : null,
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
