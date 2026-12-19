import { useEffect, useRef, useState } from "react";
import { ArrowUp, Sparkles } from "lucide-react";
import { isFinished, type Run, engines, type Conversation, type Project } from "@workfloor/shared";
import { useQuery, useAction } from "@/lib/query";
import { api } from "@/lib/live";
import { PlanCard } from "./proposal";
import { Button } from "./ui/button";

export function Chat({ project, runs, show }: { project: Project; runs: Run[]; show: (id: string) => void }) {
  const active = runs.filter((r) => !isFinished(r.status));
  const [targetId, target] = useState("");
  const stale = !!targetId && !active.some((r) => r.id === targetId);
  const path = "projects/" + project.id + "/chat";
  const [version, refresh] = useState(0);
  const { data, error } = useQuery<Conversation>(path, version);
  const action = useAction();
  const [message, setMessage] = useState("");
  const transcript = useRef<HTMLDivElement>(null);
  const planner = data?.planner;
  const last = data?.turns.at(-1);
  const waiting = last?.status === "queued" || last?.status === "planning";
  useEffect(() => {
    const timer = setInterval(() => refresh((v) => v + 1), waiting ? 900 : 5000);
    return () => clearInterval(timer);
  }, [waiting]);
  useEffect(() => {
    const el = transcript.current;
    if (el) {
      const latest = el.lastElementChild as HTMLElement | null;
      el.scrollTop = latest ? latest.offsetTop - el.offsetTop : el.scrollHeight;
    }
  }, [last?.id, last?.status]);
  return (
    <section className="conversation card" aria-label="Project conversation">
      <div className="flex items-center gap-2">
        <Sparkles size={18} className="text-primary" />
        <h2>Planner</h2>
        <small className="ml-auto truncate">
          {planner ? engines[planner.engine] + " · " + planner.model : "Local checks"}
        </small>
      </div>
      {planner && !last && (
        <div className="welcome">
          <h2>What would you like to build?</h2>
          <p>Describe your goal. Review the team and tasks before any work starts.</p>
        </div>
      )}
      <div ref={transcript} aria-live="polite" className="thread">
        {data?.turns.map((turn) => (
          <article key={turn.id}>
            {turn.target && (
              <small className="justify-self-end">
                {turn.target.title} · v{turn.target.version}
              </small>
            )}
            <p className="sent">{turn.message}</p>
            <p className={turn.status === "failed" ? "text-red-700" : ""}>
              {turn.reply || (turn.status === "queued" ? "Waiting for runner…" : "Planning…")}
            </p>
            <PlanCard
              turn={turn}
              project={project}
              latest={last?.id === turn.id}
              refresh={() => refresh((v) => v + 1)}
              show={show}
            />
            {turn.inputTokens !== null && (
              <small>
                {turn.inputTokens} input · {turn.outputTokens} output tokens
              </small>
            )}
          </article>
        ))}
      </div>
      {planner ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (stale || !message.trim() || waiting) return;
            void action.submit(async () => {
              await api(path, { ...planner, targetId: targetId || undefined, message, after: last?.id ?? 0 });
              setMessage("");
              refresh((v) => v + 1);
            });
          }}
        >
          {(active.length > 0 || stale) && (
            <label className="block mt-2 max-w-sm">
              Conversation scope
              <select value={targetId} onChange={(e) => target(e.target.value)}>
                <option value="">New plan</option>
                {stale && (
                  <option disabled value={targetId}>
                    Run ended · choose another scope
                  </option>
                )}
                {active.map((run) => (
                  <option key={run.id} value={run.id}>
                    Revise · {run.title} · v{run.version}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="write">
            <textarea
              aria-label="Message planner"
              placeholder="What should we work on?"
              rows={1}
              maxLength={6000}
              disabled={action.busy}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <Button
              aria-label="Send message"
              disabled={stale || !message.trim() || !!waiting || action.busy}
              size="icon"
            >
              <ArrowUp />
            </Button>
          </div>
          <small>
            Sending shares recent chat and team details with the provider.{" "}
            {targetId && "Includes this run’s task prompts, file names and state. "}{" "}
            {planner.engine === "cli" && "Codex may read workspace files. "}Charges may apply.
          </small>
        </form>
      ) : (
        <details>
          <summary>{data ? "Connect a planner to start a conversation" : "Checking the runner…"}</summary>
          <p>
            Set WORKFLOOR_PLANNER to cli/model or api/model on the runner using an enabled model, then restart
            it. You can use New run for local checks anytime.
          </p>
        </details>
      )}
      {(action.error || error) && <p role="alert">{action.error || error}</p>}
    </section>
  );
}
