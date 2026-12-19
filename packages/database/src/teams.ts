import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import { type Project, type WorkerInput, type Worker, type TeamChange } from "@workfloor/shared";
import { WorkflowConflict } from "./workflows";

export async function addProfile(tx: Knex, profile: WorkerInput) {
  const { engine, model } = profile;
  if (
    engine !== "local" &&
    !(await tx("runners")
      .whereRaw("capabilities -> ?::text @> ?::jsonb", [engine, JSON.stringify([model])])
      .first())
  )
    throw new WorkflowConflict("Select a model available on this runner.");
  const [worker] = await tx("runners")
    .insert({ ...profile, name: randomUUID() })
    .returning("*");
  return worker as Worker;
}

export async function changeTeam(db: Knex, projectId: string, change: TeamChange) {
  return db.transaction(async (tx) => {
    const project: Project | undefined = await tx("projects").where({ id: projectId }).forUpdate().first();
    if (!project || project.archived) throw new WorkflowConflict("Select an active project.");
    const team = project.team;
    if (change.action === "remove") {
      if (!team.includes(change.worker) || team.length === 1)
        throw new WorkflowConflict("Keep at least one worker on the project.");
      const pending = await tx("tasks")
        .join("runs", "runs.id", "tasks.runId")
        .where({ "runs.projectId": projectId, runner: change.worker })
        .whereIn("tasks.status", ["queued", "running"])
        .first();
      if (pending)
        throw new WorkflowConflict(
          "This worker still has unfinished tasks. Finish or transfer them before removal.",
        );
      team.splice(team.indexOf(change.worker), 1);
    } else {
      if (team.length >= 32) throw new WorkflowConflict("This project already has 32 workers.");
      const worker =
        change.action === "create"
          ? await addProfile(tx, change.profile)
          : await tx("runners").where({ name: change.worker }).first();
      if (!worker || team.includes(worker.name)) throw new WorkflowConflict("Select an available worker.");
      team.push(worker.name);
    }
    await tx("projects").where({ id: projectId }).update({ team });
    return project;
  });
}
