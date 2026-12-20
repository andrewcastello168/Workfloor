import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import {
  available,
  runners,
  type Project,
  type WorkerInput,
  type Worker,
  type TeamChange,
} from "@workfloor/shared";
import { liveCapabilities } from "./queue";
import { WorkflowConflict } from "./workflows";

// Serialize changes that affect name resolution. Runner UUIDs remain stable.
// Only memberships within a project (and the built-in starter set) must be unique.
export async function lockNames(tx: Knex) {
  await tx.raw("select pg_advisory_xact_lock(hashtext(current_schema()::text), 49213)");
}
export async function ensureName(tx: Knex, team: string[], displayName: string) {
  if (
    await tx("runners")
      .whereIn("name", team)
      .whereRaw('lower("displayName") = lower(?)', [displayName])
      .first("name")
  )
    throw new WorkflowConflict("That worker name is already used on this team.");
}

export function configureProfile(db: Knex, name: string, profile: WorkerInput) {
  return db.transaction(async (tx) => {
    await lockNames(tx);
    const groups: { team: string[] }[] = await tx("projects")
      .whereRaw("? = ANY(team)", [name])
      .select("team");
    if (groups.length > 1) throw new WorkflowConflict("Edit shared profiles within a project.");
    const peers = groups.flatMap((group) => group.team);
    if (runners.some((r) => r === name)) peers.push(...runners);
    await ensureName(
      tx,
      peers.filter((n) => n !== name),
      profile.displayName,
    );
    await tx("runners").where({ name }).update(profile);
  });
}

export async function addProfile(tx: Knex, profile: WorkerInput) {
  if (profile.engine !== "local") {
    const online = await liveCapabilities(tx);
    if (!online || !available(online, profile))
      throw new WorkflowConflict("Select a model available on this runner.");
  }
  const [worker] = await tx("runners")
    .insert({ ...profile, name: randomUUID() })
    .returning("*");
  return worker as Worker;
}

export async function changeTeam(db: Knex, projectId: string, change: TeamChange) {
  return db.transaction(async (tx) => {
    await lockNames(tx);
    const project: Project | undefined = await tx("projects").where({ id: projectId }).forUpdate().first();
    if (!project || project.archived) throw new WorkflowConflict("Select an active project.");
    const team = project.team;
    if (change.action === "remove") {
      if (!team.includes(change.worker)) throw new WorkflowConflict("Select a member of this project.");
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
      if (
        change.action === "add" &&
        (await tx("projects").whereRaw("? = any(team)", [worker.name]).first("id"))
      )
        throw new WorkflowConflict("Copy a template to create a separate project worker.");
      await ensureName(tx, team, worker.displayName);
      team.push(worker.name);
    }
    await tx("projects").where({ id: projectId }).update({ team });
    return project;
  });
}

// Legacy projects could reference one shared runner. Keep its historical id and
// fork only the edited membership after unfinished assignments have drained.
export async function editMember(db: Knex, projectId: string, name: string, profile: WorkerInput) {
  return db.transaction(async (tx) => {
    await lockNames(tx);
    const project = await tx("projects").where({ id: projectId, archived: false }).forUpdate().first();
    if (!project?.team.includes(name)) throw new WorkflowConflict("Select a current member.");
    if (await tx("projects").whereNot({ id: projectId }).whereRaw("?=any(team)", [name]).first()) {
      if (
        await tx("tasks")
          .join("runs", "tasks.runId", "runs.id")
          .where({ "runs.projectId": projectId, runner: name })
          .whereIn("tasks.status", ["queued", "running"])
          .first()
      )
        throw new WorkflowConflict(
          "Finish or transfer outstanding work before separating this legacy profile.",
        );
      await ensureName(
        tx,
        project.team.filter((id: string) => id !== name),
        profile.displayName,
      );
      const next = await addProfile(tx, profile);
      await tx("projects")
        .where({ id: projectId })
        .update({ team: project.team.map((id: string) => (id === name ? next.name : id)) });
      return next;
    }
    if (profile.engine !== "local") {
      const online = await liveCapabilities(tx);
      if (!online || !available(online, profile)) throw new WorkflowConflict("Select an available model.");
    }
    await configureProfile(tx, name, profile);
    return tx("runners").where({ name }).first();
  });
}
