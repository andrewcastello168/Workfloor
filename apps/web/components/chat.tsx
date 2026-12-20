import { useEffect, useRef, useState } from "react";
import { Send, Pencil } from "lucide-react";
import {
  isFinished,
  type Run,
  engines,
  type Capabilities,
  type Conversation,
  type Project,
} from "@workfloor/shared";
import { useQuery, useAction } from "@/lib/query";
import { api } from "@/lib/live";
import { PlanCard } from "./proposal";
import { Avatar } from "./office";
import { Button } from "./ui/button";

export function Chat({
  project,
  runs,
  show,
  capabilities,
  message,
  setMessage,
  edit,
  profile,
}: {
  message: string;
  setMessage: (s: string) => void;
  capabilities: Capabilities;
  project?: Project;
  edit: () => void;
  profile: import("@workfloor/shared").Coordinator;
  runs: Run[];
  show: (id: string) => void;
}) {
  const active = runs.filter((r) => !isFinished(r.status));
  const path = project ? "projects/" + project.id + "/chat" : "director/chat";
  const [version, refresh] = useState(0);
  const { data, error } = useQuery<Conversation>(path, version);
  const action = useAction();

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
    <section className="conversation card" aria-label={project ? "Project conversation" : "Executive office"}>
      {!project && (
        <header>
          <h2>Executive office</h2>
          <span className={"standby " + (planner ? "ready" : "")}>
            {planner ? "Available" : "Setup needed"}
          </span>
        </header>
      )}
      <div className="lead-line">
        <Avatar index={profile.avatar} size={39} />
        <div>
          <strong>{profile.displayName}</strong>
          <small>
            {project ? "Team Lead" : "AI Director"} ·{" "}
            {planner
              ? (planner.engine === "custom"
                  ? (capabilities.gateway?.name ?? "Custom API")
                  : engines[planner.engine]) +
                " · " +
                planner.model
              : "Connect a model"}
          </small>
        </div>
        <button aria-label={project ? "Edit Team Lead" : "Edit Director"} onClick={edit}>
          <Pencil size={15} /> Edit
        </button>
      </div>
      <div ref={transcript} aria-live="polite" className="thread">
        {!last && (
          <div className="intro">
            <p>
              {project
                ? project.name + " is ready. What would you like us to work on?"
                : "I can summarize your projects, identify blockers and compare reported usage. Open a project to plan changes with its Team Lead."}
            </p>
            {(project
              ? ["Inspect this workspace", "Plan Google OAuth", "Prepare launch content"]
              : ["Summarize projects", "Check pending approvals", "Compare token usage"]
            ).map((s) => (
              <button
                key={s}
                onClick={() => {
                  setMessage(s);
                  document.querySelector<HTMLTextAreaElement>(".write textarea")?.focus();
                }}
              >
                {s}
              </button>
            ))}
          </div>
        )}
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
            {project && (
              <PlanCard
                turn={turn}
                capabilities={capabilities}
                after={last!.id}
                project={project}
                latest={card?.id === turn.id}
                refresh={() => refresh((v) => v + 1)}
                show={show}
              />
            )}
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
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!planner) {
            location.hash = "Settings";
            return;
          }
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
            aria-label={project ? "Message planner" : "Message Director"}
            placeholder={
              active.length
                ? "Ask a question or suggest a change…"
                : (project ? "Tell " : "Message ") + profile.displayName + "…"
            }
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
          {planner && (
            <Button
              aria-label="Send message"
              disabled={!message.trim() || !!waiting || action.busy}
              size="icon"
            >
              <Send />
            </Button>
          )}
        </div>
        {planner ? (
          <small>
            {project
              ? "Shares chat, roles and run summaries. "
              : "Shares project names, run summaries, usage and Director chat. "}
            {project?.source === "local" && planner.engine === "cli" && "Codex may read workspace files. "}
            {planner.engine === "custom" &&
              capabilities.gateway &&
              "Destination · " + capabilities.gateway.base + ". "}
            Charges may apply.
          </small>
        ) : (
          <div className="mt-3 grid gap-2">
            <Button disabled={!data}>Connect a planner</Button>
            <small>
              Your draft stays in this tab while you connect a model. Choose a planner in Settings.
            </small>
          </div>
        )}
      </form>
      {(action.error || error) && <p role="alert">{action.error || error}</p>}
    </section>
  );
}
