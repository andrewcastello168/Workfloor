import { useEffect, useRef, useState } from "react";
import { ArrowUp, Sparkles } from "lucide-react";
import { isFinished, type Run, engines, type Conversation, type Project } from "@workfloor/shared";
import { useQuery, useAction } from "@/lib/query";
import { api } from "@/lib/live";
import { PlanCard } from "./proposal";
import { Button } from "./ui/button";

export function Chat({ project, runs, show }: { project: Project; runs: Run[]; show: (id: string) => void }) {
  const active = runs.filter((r) => !isFinished(r.status));
  const path = "projects/" + project.id + "/chat";
  const [version, refresh] = useState(0);
  const { data, error } = useQuery<Conversation>(path, version);
  const action = useAction();
  const [message, setMessage] = useState("");
  const transcript = useRef<HTMLDivElement>(null);
  const pending = useRef<HTMLElement>(null);
  const planner = data?.planner;
  const last = data?.turns.at(-1);
  const card = data?.turns.findLast((t) => t.status !== "answered" || t.proposal || t.revision);
  const pendingTitle = !card?.decision && (card?.proposal?.title ?? (card?.revision && card.target?.title));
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
          <article key={turn.id} ref={card?.id === turn.id ? pending : null} tabIndex={-1}>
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
              latest={card?.id === turn.id}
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
      {pendingTitle && card?.id !== last?.id && (
        <button
          type="button"
          className="mt-2 max-w-full truncate text-sm text-primary hover:underline"
          onClick={() => {
            pending.current?.focus({ preventScroll: true });
            pending.current?.scrollIntoView({ block: "start" });
          }}
        >
          Back to proposal · {pendingTitle}
        </button>
      )}
      {planner ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!message.trim() || waiting) return;
            void action.submit(async () => {
              await api(path, { ...planner, message, after: last?.id ?? 0 });
              setMessage("");
              refresh((v) => v + 1);
            });
          }}
        >
          {active.length > 0 && (
            <small className="mt-2 block">
              {active.length === 1 ? (
                <>
                  Active ·{" "}
                  <button
                    type="button"
                    className="text-primary hover:underline"
                    onClick={() => show(active[0].id)}
                  >
                    {active[0].title}
                  </button>
                </>
              ) : (
                <>{active.length} active runs · Mention a name if needed</>
              )}
            </small>
          )}
          <div className="write">
            <textarea
              aria-label="Message planner"
              placeholder={active.length ? "Ask a question or suggest a change…" : "What should we work on?"}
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
              disabled={!message.trim() || !!waiting || action.busy}
              size="icon"
            >
              <ArrowUp />
            </Button>
          </div>
          <small>
            Sending shares recent chat, team and run summaries with the provider.{" "}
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
