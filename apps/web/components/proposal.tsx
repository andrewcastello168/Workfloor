import { useState } from "react";
import { Pencil } from "lucide-react";
import { Avatar } from "./office";
import { Customize } from "./manage";
import { Dialog, DialogContent } from "./ui/dialog";
import {
  validateTeam,
  type Capabilities,
  type WorkerInput,
  prerequisites,
  actions,
  engines,
  permission,
  type Turn,
  type Project,
} from "@workfloor/shared";
import { Button } from "./ui/button";
import { useAction } from "@/lib/query";
import { api } from "@/lib/live";
export function PlanCard({
  turn,
  capabilities,
  after,
  latest,
  project,
  refresh,
  show,
}: {
  turn: Turn;
  capabilities: Capabilities;
  after: number;
  latest: boolean;
  project: Project;
  refresh: () => void;
  show: (id: string) => void;
}) {
  const { error, busy, submit } = useAction();
  const [editing, edit] = useState<WorkerInput>();
  const revision = turn.revision;
  const previous = turn.target;
  const plan =
    turn.proposal ??
    (revision && previous ? { title: previous.title, team: revision.team, steps: [] } : null);
  if (!plan) return null;
  const issue = validateTeam((turn.proposal ?? revision)!, capabilities);
  const respond = (decision: string) =>
    submit(async () => {
      const answer = await api<{ runId: string | null }>("projects/" + project.id + "/decision", {
        decision,
        id: turn.id,
      });
      refresh();
      if (answer.runId) show(answer.runId);
    });
  if (turn.runId)
    return (
      <Button variant="outline" onClick={() => show(turn.runId!)}>
        View run · {plan.title}
      </Button>
    );
  if (!latest || turn.decision)
    return (
      <small>
        {turn.decision ? "Dismissed" : "Superseded"} · {plan.title}
      </small>
    );
  return (
    <div className="plan stack">
      <div>
        <small>
          {previous
            ? "Revision · v" + previous.version + " → v" + (previous.version + 1)
            : "Proposed plan · " + plan.team.length + (plan.team.length === 1 ? " worker" : " workers")}
        </small>
        <h2>{plan.title}</h2>
        {turn.proposal?.objective && <p>{turn.proposal.objective}</p>}
        {turn.proposal?.warnings?.map((w, i) => (
          <p key={i} className="notice mt-2">
            {w}
          </p>
        ))}
        {!revision && <small>Token estimate unavailable · Usage is recorded when reported.</small>}
      </div>
      <Dialog
        open={!!editing}
        onOpenChange={(open) => {
          if (!open) edit(undefined);
        }}
      >
        <DialogContent>
          {editing && (
            <Customize
              draft
              defaults={editing}
              capabilities={capabilities}
              save={async (profile) => {
                await api("projects/" + project.id + "/refine-worker", {
                  id: turn.id,
                  after,
                  worker: editing.displayName,
                  profile,
                });
                edit(undefined);
                refresh();
              }}
            />
          )}
        </DialogContent>
      </Dialog>
      <div className="grid gap-2">
        {plan.team.map((w) => (
          <button
            key={w.displayName}
            className="proposal-member"
            aria-label={"Edit proposed worker " + w.displayName}
            onClick={() => edit(w)}
          >
            <Avatar index={w.avatar} size={36} />
            <span className="min-w-0">
              <strong>{w.displayName}</strong>
              {previous && !previous.team.some((x) => x.displayName === w.displayName) ? " (new)" : ""} ·{" "}
              {w.role}
              <small className="block">
                {w.engine === "custom" && capabilities.gateway
                  ? capabilities.gateway.name + " · " + capabilities.gateway.base
                  : engines[w.engine]}{" "}
                {w.model} {w.engine !== "local" && " · " + (w.effort ?? "Default reasoning")}
              </small>
              <small className="block">
                {w.permissions?.checks === false ? "Inspection only" : "Checks allowed"}
                {w.permissions?.edits ? " · Scoped edits" : ""}
              </small>
              {w.instructions && <span className="block">{w.instructions}</span>}
            </span>
            <Pencil size={14} />
          </button>
        ))}
      </div>
      {revision && previous && (
        <>
          {revision.remove.length > 0 && (
            <p>Remove after active work finishes · {revision.remove.join(", ")}</p>
          )}
          {revision.changes.map(({ step, task }) => {
            const was = previous.tasks.find((t) => t.step === step);
            const name = previous.team.find((w) => w.name === was?.runner)?.displayName;
            return (
              <div className="border-t pt-2" key={step}>
                <strong>
                  {task ? (was ? "Update" : "Add") : "Cancel"} step {step}
                </strong>
                {was && (
                  <p>
                    Previously {actions[was.kind]} · {name} {was.model} ·{" "}
                    {was.dependsOn.length ? "after " + was.dependsOn.join(", ") : "independent"}
                  </p>
                )}
                {task && (
                  <>
                    <p>
                      {actions[task.kind]} · {task.worker} ·{" "}
                      {task.dependsOn.length ? "after " + task.dependsOn.join(", ") : "independent"}
                    </p>
                    <p>{task.prompt}</p>
                    <small>
                      {permission(task.kind, plan.team.find((w) => w.displayName === task.worker)!.engine)}
                      {task.includePrevious && " · share preceding output"}
                      {task.files?.length ? " · share and commit " + task.files.join(", ") : ""}
                      {(task.review || task.kind === "prompt") && " · approval required"}
                    </small>
                  </>
                )}
              </div>
            );
          })}
          <p>Impact · {revision.impact}</p>
          <p>Rework · {revision.rework}</p>
          <small>
            Additional tasks ·{" "}
            {revision.changes.filter((c) => c.task && c.step > previous.tasks.length).length}· Token estimate
            unavailable. Active and completed work stays intact.
          </small>
        </>
      )}
      <ol>
        {plan.steps.map((s, i) => (
          <li key={i} className="py-2 border-t">
            <strong>
              {i + 1}. {actions[s.kind]}
            </strong>{" "}
            · {s.worker}
            {s.prompt && <p>{s.prompt}</p>}
            {!!s.files?.length && <p>Share file contents and commit isolated edits · {s.files.join(", ")}</p>}
            <small>
              {prerequisites(s, i).length ? "After " + prerequisites(s, i).join(", ") : "Ready immediately"} ·{" "}
              {s.kind !== "prompt" && "Local check · "}
              {permission(s.kind, plan.team.find((w) => w.displayName === s.worker)!.engine)}
              {s.includePrevious && " · share prior output"}
              {(s.kind === "prompt" || s.review) && " · review before execution"}
            </small>
          </li>
        ))}
      </ol>
      <small>
        {revision
          ? "Approval applies these changes to the current run. Profile changes apply only to the listed tasks."
          : "Approval adds new team members and starts this run. Existing profiles keep their defaults."}
      </small>
      {(error || issue) && <p role="alert">{error || issue}</p>}
      <div className="actions flex-wrap">
        <Button variant="ghost" disabled={busy} onClick={() => respond("dismiss")}>
          {revision ? "Keep current plan" : "Dismiss"}
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => document.querySelector("textarea")?.focus()}>
          Refine in chat
        </Button>
        <Button disabled={busy || !!issue} onClick={() => respond("approve")}>
          {revision ? "Approve revision" : "Approve & start"}
        </Button>
      </div>
    </div>
  );
}
