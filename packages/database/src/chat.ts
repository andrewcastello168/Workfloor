import type { Knex } from "knex";
import {
  available,
  type MeterTotals,
  type Coordinator,
  type Planner,
  type Turn,
  type Message,
} from "@workfloor/shared";
import { WorkflowConflict } from "./workflows";
import { activeTargets, readTarget } from "./revisions";
import { liveCapabilities } from "./queue";
export async function totals(db: Knex): Promise<MeterTotals[]> {
  return (
    await db.raw(`select "projectId",sum("inputTokens"::bigint+"outputTokens") as tokens,count(*) as requests,count("inputTokens"::bigint+"outputTokens") as reported from (
 select "projectId","inputTokens","outputTokens" from turns where status in ('answered','failed') and ("startedAt" is not null or "inputTokens" is not null)
 union all select r."projectId",t."inputTokens",t."outputTokens" from tasks t join runs r on r.id=t."runId"
 where t.engine <> 'local' and t."startedAt" is not null and t.status in ('completed','failed','cancelled')
 ) u group by "projectId"`)
  ).rows;
}
export async function coordinator(db: Knex, projectId: string | null) {
  const row = await (
    projectId ? db("projects").where({ id: projectId }) : db("headquarters").where({ id: 1 })
  ).first("lead");
  if (!row) throw new WorkflowConflict("Office unavailable.");
  return row.lead as Coordinator;
}
export async function availablePlanner(db: Knex, override?: Planner | null) {
  const caps = await liveCapabilities(db);
  if (override) return caps && available(caps, override) ? override : undefined;
  return caps?.planner;
}
export async function conversation(db: Knex, projectId: string | null) {
  const person = await coordinator(db, projectId);
  const turns: Turn[] = await db("turns").where({ projectId }).orderBy("id", "desc").limit(50);
  const usage = await db("turns")
    .where({ projectId })
    .sum({ input: "inputTokens", output: "outputTokens" })
    .count({ reported: "inputTokens" })
    .first();
  return {
    turns: turns.reverse(),
    coordinator: person,
    planner: await availablePlanner(db, person.planner),
    usage,
  };
}
export function sendMessage(db: Knex, projectId: string | null, body: Message) {
  return db.transaction(async (tx) => {
    if (!projectId && body.targetId) throw new WorkflowConflict("Open the project to revise a run.");
    const project = await (
      projectId
        ? tx("projects").where({ id: projectId, archived: false })
        : tx("headquarters").where({ id: 1 })
    )
      .forUpdate()
      .first();
    if (!project) throw new WorkflowConflict("Choose an active project.");
    const target = await availablePlanner(tx, project.lead.planner);
    if (!target || target.engine !== body.engine || target.model !== body.model)
      throw new WorkflowConflict("Planner unavailable or changed. Review the current provider.");
    const last = await tx("turns").where({ projectId }).orderBy("id", "desc").first();
    if ((last?.id ?? 0) !== body.after || ["queued", "planning"].includes(last?.status))
      throw new WorkflowConflict("Conversation changed. Check the latest response.");
    const snapshot = body.targetId ? await readTarget(tx, project, body.targetId) : null;
    const [turn] = await tx("turns")
      .insert({ projectId, target: snapshot, message: body.message, ...target })
      .returning("*");
    return turn as Turn;
  });
}

// A runner can restart with a different allowlist. Expire unclaimed turns as
// well as timed-out requests so a changed model cannot strand a project.
export async function expireRequests(db: Knex) {
  await db("turns")
    .where((q) => q.where({ status: "queued" }).whereRaw(`"createdAt" < now() - interval '3 minutes'`))
    .orWhere((q) => q.where({ status: "planning" }).whereRaw(`"startedAt" < now() - interval '3 minutes'`))
    .update({ status: "failed", reply: "Planner unavailable. Check provider history before resending." });
}
export async function nextMessage(db: Knex, planner: Planner | Planner[]) {
  const options = Array.isArray(planner) ? planner : [planner];
  if (!options.length) return;
  return db.transaction(async (tx) => {
    const turn: Turn | undefined = await tx("turns")
      .where({ status: "queued" })
      .whereIn(
        ["engine", "model"],
        options.map((p) => [p.engine, p.model]),
      )
      .whereRaw(`"createdAt" >= now() - interval '3 minutes'`)
      .forUpdate()
      .skipLocked()
      .orderBy("id")
      .first();
    if (!turn) return;
    if (!turn.projectId) {
      await tx("turns").where({ id: turn.id }).update({ status: "planning", startedAt: tx.fn.now() });
      const history = await tx("turns")
        .whereNull("projectId")
        .where({ status: "answered" })
        .orderBy("id", "desc")
        .limit(8)
        .select("message", "reply");
      const projects = await tx("projects")
        .where({ archived: false })
        .select("id", "name", tx.raw("cardinality(team)+1 as members"));
      const runs = await tx("runs")
        .whereIn(
          "projectId",
          projects.map((p) => p.id),
        )
        .orderBy("updatedAt", "desc")
        .limit(100)
        .select("projectId", "title", "status", "total", "completed");
      return {
        turn,
        targets: [],
        workspace: "",
        context: {
          director: await coordinator(tx, null),
          projects,
          runs,
          usage: await totals(tx),
          history: history.reverse(),
          message: turn.message,
        },
      };
    }
    const project = await tx("projects").where({ id: turn.projectId, archived: false }).first();
    if (!project) {
      await tx("turns").where({ id: turn.id }).update({ status: "failed", reply: "Project archived." });
      return;
    }
    await tx("turns").where({ id: turn.id }).update({ status: "planning", startedAt: tx.fn.now() });
    const history = await tx("turns")
      .where({ projectId: project.id, status: "answered" })
      .where("id", "<", turn.id)
      .orderBy("id", "desc")
      .select(
        "message",
        "reply",
        "proposal",
        "revision",
        "decision",
        "runId",
        tx.raw(`target ->> 'id' AS "targetId"`),
      )
      .limit(8);
    const team = await tx("runners")
      .whereIn("name", project.team)
      .select("displayName", "role", "engine", "model", "effort", "permissions", "avatar");
    const targets = turn.target ? [turn.target] : await activeTargets(tx, project);
    const recent = await tx("runs")
      .where({ projectId: project.id, status: "completed" })
      .orderBy("updatedAt", "desc")
      .first("id", "title", "version", "total");
    const lastCompleted = recent
      ? {
          ...recent,
          steps: await tx("tasks")
            .where({ runId: recent.id, retired: false })
            .orderBy("step")
            .select("step", "kind", "status"),
        }
      : null;
    return {
      turn,
      targets,
      workspace: project.workspace,
      context: {
        // Automatic routing only needs task metadata. Keep user-written task
        // prompts, file lists and execution results out of the automatic lookup.
        activeRuns: targets.map(({ id, title, version, tasks, team: members, status }) => ({
          id,
          title,
          version,
          status,
          tasks: tasks.map(({ step, kind, status, runner, engine, model, dependsOn, retired, review }) => ({
            step,
            kind,
            status,
            engine,
            model,
            dependsOn,
            retired,
            review,
            worker: members.find((member) => member.name === runner)?.displayName ?? runner,
          })),
        })),
        lastCompleted,
        target: turn.target,
        project: project.name,
        description: project.description,
        lead: project.lead,
        roleTemplates: (await tx("templates").select("profile").limit(64)).map(({ profile }) => profile),
        team,
        history: history.reverse(),
        message: turn.message,
      },
    };
  });
}
