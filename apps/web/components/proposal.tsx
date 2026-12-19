import { prerequisites, actions, engines, permission, type Turn, type Project } from "@workfloor/shared";
import { Button } from "./ui/button";
import { useAction } from "@/lib/query";
import { api } from "@/lib/live";
export function PlanCard({
  turn,
  latest,
  project,
  refresh,
  show,
}: {
  turn: Turn;
  latest: boolean;
  project: Project;
  refresh: () => void;
  show: (id: string) => void;
}) {
  const { error, busy, submit } = useAction();
  const plan = turn.proposal;
  if (!plan) return null;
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
        <small>Proposed plan · {plan.team.length} workers</small>
        <h2>{plan.title}</h2>
      </div>
      <div className="flex flex-wrap gap-2">
        {plan.team.map((w) => (
          <div key={w.displayName} className="rounded-lg border bg-white px-3 py-2">
            <strong>{w.displayName}</strong> · {w.role}
            <small className="block">
              {engines[w.engine]} {w.model}
            </small>
            {w.instructions && <p>{w.instructions}</p>}
          </div>
        ))}
      </div>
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
              {permission(s.kind, plan.team.find((w) => w.displayName === s.worker)!.engine)}
              {s.includePrevious && " · share prior output"}
              {(s.kind === "prompt" || s.review) && " · review before execution"}
            </small>
          </li>
        ))}
      </ol>
      <small>
        Approval adds new team members and starts this run. Existing profiles keep their defaults.
      </small>
      {error && <p role="alert">{error}</p>}
      <div className="actions flex-wrap">
        <Button variant="ghost" disabled={busy} onClick={() => respond("dismiss")}>
          Dismiss
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => document.querySelector("textarea")?.focus()}>
          Refine in chat
        </Button>
        <Button disabled={busy} onClick={() => respond("approve")}>
          Approve & start
        </Button>
      </div>
    </div>
  );
}
