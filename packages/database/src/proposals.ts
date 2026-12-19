import type { Knex } from "knex";
import {
  proposalSchema,
  runInput,
  type WorkerInput,
  type Project,
  type Decision,
  type Proposal,
  type Worker,
} from "@workfloor/shared";
import { createRun, WorkflowConflict } from "./workflows";
import { addProfile } from "./teams";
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
    const worker = existing ?? (await addProfile(tx, profile));
    if (!existing) project.team.push(worker.name);
    targets.set(displayName, worker.name);
    profiles.set(worker.name, profile);
  }
  if (project.team.length > 32) throw new WorkflowConflict("The project would exceed its 32 member limit.");
  await tx("projects").where({ id: project.id }).update({ team: project.team });
  return { targets, profiles };
}
export async function decide(db: Knex, projectId: string, decision: Decision) {
  return db.transaction(async (tx) => {
    const project: Project | undefined = await tx("projects")
      .where({ id: projectId, archived: false })
      .forUpdate()
      .first();
    // Informational replies leave the last card open. A newer card or an
    // in-flight request must prevent approval of the older proposal.
    const turn = await tx("turns")
      .where({ projectId })
      .andWhere((q) => q.whereNot("status", "answered").orWhereNotNull("proposal").orWhereNotNull("revision"))
      .orderBy("id", "desc")
      .forUpdate()
      .first();
    if (
      !project ||
      (!turn?.proposal && !turn?.revision) ||
      turn.id !== decision.id ||
      turn.decision ||
      turn.status !== "answered"
    )
      throw new WorkflowConflict("This proposal has changed or is no longer pending.");
    let runId: string | null = null;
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
