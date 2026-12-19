import type { Knex } from "knex";
import { type Planner, type Turn, type Message } from "@workfloor/shared";
import { WorkflowConflict } from "./workflows";
import { readTarget } from "./revisions";
import { expired } from "./queue";
export async function availablePlanner(db: Knex) {
  const row = await db("runners")
    .whereRaw("heartbeat > " + expired)
    .whereRaw("capabilities -> 'planner' is not null")
    .first("capabilities");
  return row?.capabilities.planner as Planner | undefined;
}
export async function conversation(db: Knex, projectId: string) {
  const turns: Turn[] = await db("turns").where({ projectId }).orderBy("id", "desc").limit(50);
  const usage = await db("turns")
    .where({ projectId })
    .sum({ input: "inputTokens", output: "outputTokens" })
    .count({ reported: "inputTokens" })
    .first();
  return { turns: turns.reverse(), planner: await availablePlanner(db), usage };
}
export function sendMessage(db: Knex, projectId: string, body: Message) {
  return db.transaction(async (tx) => {
    const project = await tx("projects").where({ id: projectId, archived: false }).forUpdate().first();
    if (!project) throw new WorkflowConflict("Choose an active project.");
    const target = await availablePlanner(tx);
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
export async function nextMessage(db: Knex, planner: Planner) {
  return db.transaction(async (tx) => {
    const turn: Turn | undefined = await tx("turns")
      .where({ status: "queued", ...planner })
      .whereRaw(`"createdAt" >= now() - interval '3 minutes'`)
      .forUpdate()
      .skipLocked()
      .orderBy("id")
      .first();
    if (!turn) return;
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
      .select("message", "reply", "proposal", "revision", "decision")
      .limit(8);
    const team = await tx("runners")
      .whereIn("name", project.team)
      .select("displayName", "role", "engine", "model");
    return {
      turn,
      workspace: project.workspace,
      context: {
        target: turn.target,
        project: project.name,
        description: project.description,
        team,
        history: history.reverse(),
        message: turn.message,
      },
    };
  });
}
