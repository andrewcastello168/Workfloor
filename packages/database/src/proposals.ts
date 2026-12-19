import type { Knex } from "knex";
import {
  proposalSchema,
  revisionSchema,
  validateTeam,
  type Refinement,
  type Capabilities,
  type Revision,
  type Turn,
  runInput,
  type WorkerInput,
  type Project,
  type Decision,
  type Proposal,
  type Worker,
} from "@workfloor/shared";
import { createRun, WorkflowConflict } from "./workflows";
import { addProfile, ensureName, lockNames } from "./teams";
import { revise } from "./revisions";
import { expired } from "./queue";

export async function resolveTeam(tx: Knex, project: Project, team: Proposal["team"]) {
  const members: Worker[] = await tx("runners").whereIn("name", project.team);
  const targets = new Map<string, string>();
  const profiles = new Map<string, WorkerInput>();
  for (const profile of team) {
    const { engine, model, displayName } = profile;
    if (
      engine !== "local" &&
      !(await tx("runners")
        .whereRaw("heartbeat > " + expired)
        .whereRaw("capabilities -> ?::text @> ?::jsonb", [engine, JSON.stringify([model])])
        .first())
    )
      throw new WorkflowConflict("A proposed provider or model is unavailable. Refine the plan.");
    const existing = members.find((w) => w.displayName === displayName);
    if (!existing) await ensureName(tx, project.team, displayName);
    const worker = existing ?? (await addProfile(tx, profile));
    if (!existing) project.team.push(worker.name);
    targets.set(displayName, worker.name);
    profiles.set(worker.name, profile);
  }
  if (project.team.length > 32) throw new WorkflowConflict("The project would exceed its 32 member limit.");
  await tx("projects").where({ id: project.id }).update({ team: project.team });
  return { targets, profiles };
}
async function checkPlan(tx: Knex, project: Project, plan: Proposal | Revision) {
  const row = await tx("runners")
    .whereRaw("heartbeat > " + expired)
    .orderBy("heartbeat", "desc")
    .first("capabilities");
  const caps: Capabilities = row?.capabilities ?? { cli: [], api: [], roots: [] };
  const issue = validateTeam(plan, caps);
  if (issue) throw new WorkflowConflict(issue);
  if (plan.team.some((w) => w.engine !== "local") && !caps.roots?.includes(project.workspace))
    throw new WorkflowConflict("Runner workspace unavailable.");
}

async function pending(tx: Knex, projectId: string, id: number) {
  const project: Project | undefined = await tx("projects")
    .where({ id: projectId, archived: false })
    .forUpdate()
    .first();
  // Informational replies leave the last card open. A newer card or an
  // in-flight request must prevent approval of the older proposal.
  const turn: Turn | undefined = await tx("turns")
    .where({ projectId })
    .andWhere((q) => q.whereNot("status", "answered").orWhereNotNull("proposal").orWhereNotNull("revision"))
    .orderBy("id", "desc")
    .forUpdate()
    .first();
  if (
    !project ||
    (!turn?.proposal && !turn?.revision) ||
    turn.id !== id ||
    turn.decision ||
    turn.status !== "answered"
  )
    throw new WorkflowConflict("This proposal has changed or is no longer pending.");
  return { project, turn };
}

// A local refinement is a new immutable card, never an edit to a running
// profile. References follow a rename and prior approval IDs become stale.
export function refineWorker(db: Knex, projectId: string, change: Refinement) {
  return db.transaction(async (tx) => {
    const { project, turn } = await pending(tx, projectId, change.id);
    const latest = await tx("turns").where({ projectId }).orderBy("id", "desc").first("id");
    if (latest.id !== change.after)
      throw new WorkflowConflict("Conversation changed. Review the latest message.");
    const plan = (turn.proposal ?? turn.revision)!;
    const index = plan.team.findIndex((w) => w.displayName === change.worker);
    if (index < 0) throw new WorkflowConflict("Worker no longer on this proposal.");
    plan.team[index] = change.profile;
    const steps = "steps" in plan ? plan.steps : plan.changes.map((c) => c.task);
    for (const step of steps) if (step?.worker === change.worker) step.worker = change.profile.displayName;
    const parsed = "steps" in plan ? proposalSchema.safeParse(plan) : revisionSchema.safeParse(plan);
    if (!parsed.success)
      throw new WorkflowConflict("Check the name and select an AI runtime for prompt tasks.");
    await checkPlan(tx, project, parsed.data);
    await tx("turns").insert({
      projectId,
      engine: turn.engine,
      model: turn.model,
      status: "answered",
      message: "Updated settings for " + change.worker,
      reply: "Review the updated proposal before approving.",
      target: turn.target,
      proposal: turn.proposal,
      revision: turn.revision,
    });
    return { updated: true };
  });
}

export async function decide(db: Knex, projectId: string, decision: Decision) {
  return db.transaction(async (tx) => {
    await lockNames(tx);
    const { project, turn } = await pending(tx, projectId, decision.id);
    let runId: string | null = null;
    if (decision.decision === "approve") await checkPlan(tx, project, (turn.proposal ?? turn.revision)!);
    if (decision.decision === "approve" && turn.revision) {
      runId = await revise(tx, project, turn);
    } else if (decision.decision === "approve") {
      const proposal = proposalSchema.parse(turn.proposal);
      const { targets, profiles } = await resolveTeam(tx, project, proposal.team);
      const steps = proposal.steps.map(({ worker, ...step }) => ({ ...step, runner: targets.get(worker) }));
      const run = await createRun(tx, runInput.parse({ projectId, title: proposal.title, steps }), profiles);
      runId = run.id;
    }
    await tx("turns").where({ id: turn.id }).update({ decision: decision.decision, runId });
    return { runId };
  });
}
