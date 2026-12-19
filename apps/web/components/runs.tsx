import { useState } from "react";
import { ChevronDown, Play, Plus, RotateCcw, Trash2 } from "lucide-react";
import {
  actions,
  engines,
  isFinished,
  type Run,
  type Worker,
  type RunDetail,
  type Intervention,
  type Floor,
  type Runner,
  type StepInput,
  type Project,
} from "@workfloor/shared";
import { useAction, useQuery } from "@/lib/query";
import { api } from "@/lib/live";
import { Avatar } from "./office";
import { Badge } from "./lists";
import { Button } from "./ui/button";
import { DialogDescription, DialogTitle } from "./ui/dialog";

function initial(runner: Runner): StepInput {
  return { runner, kind: "overview", prompt: "", review: false, includePrevious: false };
}

function hasModel(worker: Worker | undefined) {
  return (
    !!worker &&
    worker.engine !== "local" &&
    !!worker.model &&
    worker.capabilities[worker.engine].includes(worker.model)
  );
}

export function Composer({
  floor,
  runner,
  project,
  show,
  copy,
}: {
  floor: Floor;
  runner: Runner;
  project: Project;
  show: (run: Run) => void;
  copy?: RunDetail;
}) {
  const { error, busy, submit } = useAction();
  const [steps, setSteps] = useState<StepInput[]>(
    () =>
      copy?.steps.map(({ runner, kind, review, prompt, includePrevious, dependsOn }) => ({
        dependsOn,
        runner,
        kind,
        review,
        prompt,
        includePrevious,
      })) ?? [initial(runner)],
  );
  function change(i: number, values: Partial<StepInput>) {
    setSteps(steps.map((s, n) => (n === i ? { ...s, ...values } : s)));
  }
  const placeholder =
    steps.length === 1 ? actions[steps[0].kind] : actions[steps[0].kind] + " + " + (steps.length - 1);
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const title = String(new FormData(e.currentTarget).get("title")).trim() || placeholder;
        void submit(async () => show(await api<RunDetail>("runs", { projectId: project.id, title, steps })));
      }}
    >
      <DialogTitle>{copy ? "Run again" : "New run"}</DialogTitle>
      <DialogDescription>
        {project.name} · Steps use current worker settings and wait for their dependencies.
      </DialogDescription>
      <label>
        Run name
        <input name="title" maxLength={80} placeholder={placeholder} defaultValue={copy?.title} />
      </label>
      {steps.map((step, i) => {
        const worker = floor.workers.find((w) => w.name === step.runner);
        if (!worker)
          return (
            <div key={i} role="alert">
              Step {i + 1} needs a new worker.{" "}
              <button
                type="button"
                className="text-primary"
                onClick={() => change(i, { runner: floor.workers[0].name })}
              >
                Assign to {floor.workers[0]?.displayName}
              </button>
            </div>
          );
        const ai = step.kind === "prompt";
        return (
          <fieldset className="step" key={i}>
            <div className="flex items-center justify-between">
              <strong>Step {i + 1}</strong>
              {steps.length > 1 && (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={"Remove step " + (i + 1)}
                  onClick={() =>
                    setSteps(
                      steps
                        .filter((_, n) => n !== i)
                        .map((s, n) => ({
                          ...s,
                          includePrevious: n > 0 && n !== i && s.includePrevious,
                          dependsOn: s.dependsOn
                            ?.filter((d) => d !== i + 1)
                            .map((d) => (d > i + 1 ? d - 1 : d)),
                        })),
                    )
                  }
                >
                  <Trash2 />
                </Button>
              )}
            </div>
            <div className="step-fields">
              <label>
                Worker
                <select value={step.runner} onChange={(e) => change(i, { runner: e.target.value as Runner })}>
                  {floor.workers.map((w) => (
                    <option key={w.name} value={w.name}>
                      {w.displayName}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Action
                <select
                  value={step.kind}
                  onChange={(e) =>
                    change(i, {
                      kind: e.target.value as StepInput["kind"],
                      prompt: "",
                      includePrevious: false,
                    })
                  }
                >
                  {Object.entries(actions).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {i > 0 && (
              <details>
                <summary className="cursor-pointer text-sm">
                  Wait for · {(step.dependsOn ?? [i]).join(", ") || "No dependencies"}
                </summary>
                {steps.slice(0, i).map((_, n) => {
                  const deps = step.dependsOn ?? [i];
                  return (
                    <label key={n} className="toggle mt-2">
                      <input
                        type="checkbox"
                        checked={deps.includes(n + 1)}
                        disabled={step.includePrevious && n + 1 === i}
                        onChange={(e) =>
                          change(i, {
                            dependsOn: e.target.checked ? [...deps, n + 1] : deps.filter((d) => d !== n + 1),
                          })
                        }
                      />
                      Step {n + 1}
                    </label>
                  );
                })}
              </details>
            )}
            {!floor.online.includes(step.runner) && (
              <small>Queued until {worker.displayName} is online.</small>
            )}
            {ai ? (
              <>
                {!hasModel(worker) ? (
                  <p className="notice">
                    Choose a worker with a configured AI model, or set one under Workers.
                  </p>
                ) : (
                  <p>
                    {engines[worker.engine]} · {worker.model} · Approval required
                  </p>
                )}
                <label>
                  Prompt
                  <textarea
                    required
                    maxLength={6000}
                    value={step.prompt}
                    onChange={(e) => change(i, { prompt: e.target.value })}
                  />
                </label>
                {i > 0 && (
                  <label className="toggle">
                    <input
                      type="checkbox"
                      checked={step.includePrevious}
                      onChange={(e) =>
                        change(i, {
                          includePrevious: e.target.checked,
                          dependsOn: e.target.checked
                            ? [...new Set([...(step.dependsOn ?? []), i])]
                            : step.dependsOn,
                        })
                      }
                    />
                    Send the previous output as context
                  </label>
                )}
              </>
            ) : (
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={step.review}
                  onChange={(e) => change(i, { review: e.target.checked })}
                />
                Require approval before this step
              </label>
            )}
          </fieldset>
        );
      })}
      {error && <p role="alert">{error}</p>}
      <div className="actions justify-between">
        <Button
          type="button"
          variant="outline"
          disabled={steps.length >= 8}
          onClick={() =>
            setSteps([...steps, initial(floor.workers[steps.length % floor.workers.length].name)])
          }
        >
          <Plus />
          Add step
        </Button>
        <Button
          disabled={
            busy ||
            !floor.workers.length ||
            steps.some((s) => !floor.workers.some((w) => w.name === s.runner)) ||
            steps.some(
              (s) =>
                s.kind === "prompt" &&
                (!s.prompt.trim() || !hasModel(floor.workers.find((w) => w.name === s.runner))),
            )
          }
        >
          <Play />
          {busy ? "Starting…" : "Start run"}
        </Button>
      </div>
    </form>
  );
}

export function Inspector({
  id,
  floor,
  rerun,
}: {
  id: string;
  floor: Floor;
  rerun: (detail: RunDetail) => void;
}) {
  const summary = floor.runs.find((r) => r.id === id);
  const [revision, setRevision] = useState(0);
  const { data: run, error: readError } = useQuery<RunDetail>(
    "runs/" + id,
    (summary?.updatedAt ?? "") + revision,
  );
  const [note, setNote] = useState("");
  const { submit, busy, error } = useAction();
  function act(action: Intervention["action"]) {
    if (!run) return;
    void submit(async () => {
      try {
        await api("runs/" + id + "/interventions", { action, note, step: run.step, version: run.version });
        setNote("");
      } finally {
        setRevision((r) => r + 1);
      }
    });
  }
  const project = floor.projects.find((p) => p.id === run?.projectId);
  return (
    <>
      <DialogTitle className="pr-7">{run?.title ?? "Run details"}</DialogTitle>
      <DialogDescription>
        {run ? project?.name + " · " + new Date(run.createdAt).toLocaleString() : "Loading run…"}
      </DialogDescription>
      {readError && <p role="alert">{readError}</p>}
      {run && (
        <>
          <div className="flex items-center justify-between">
            <Badge status={run.status} />
            <span className="text-sm text-muted-foreground">
              Plan v{run.version} · {run.completed} of {run.total} completed
            </span>
          </div>
          <div className="divide-y rounded-xl border">
            {run.steps.map((step) => {
              const worker = floor.workers.find((w) => w.name === step.runner);
              const current = step.step === run.step;
              return (
                <details key={step.id} open={current} className="log">
                  <summary>
                    <Avatar size={32} index={worker?.avatar} />
                    <span className="min-w-0 flex-1">
                      <strong>{actions[step.kind]}</strong>
                      <small>
                        {worker?.displayName} · {engines[step.engine]} {step.model}
                      </small>
                    </span>
                    {!current && step.status !== "queued" && <Badge status={step.status} />}
                    <ChevronDown size={16} />
                  </summary>
                  {step.dependsOn.length > 0 && <small>Depends on {step.dependsOn.join(", ")}</small>}
                  {!!step.files?.length && (
                    <p className="notice">
                      Share these files from Git HEAD with the provider and allow an isolated commit:{" "}
                      {step.files.join(", ")}. Original files stay unchanged.
                    </p>
                  )}
                  {step.checkpoint && (
                    <p>
                      Checkpoint <code className="break-all">{step.checkpoint.commit}</code> in{" "}
                      <code className="break-all">{step.checkpoint.folder}</code>
                    </p>
                  )}
                  {step.prompt && (
                    <>
                      <p>Instructions and prompt</p>
                      <pre>{step.instructions + "\n\n" + step.prompt}</pre>
                      {step.includePrevious && (
                        <>
                          <p>Previous output included as context</p>
                          <pre>{run.steps[step.step - 2].output || "Waiting for previous output"}</pre>
                        </>
                      )}
                    </>
                  )}
                  {step.output && <pre>{step.output}</pre>}
                  {step.inputTokens !== null && (
                    <small>
                      {step.inputTokens} input · {step.outputTokens} output tokens
                    </small>
                  )}
                  {!step.output && step.status === "queued" && (
                    <p>
                      {!current
                        ? step.dependsOn.some((n) => run.steps[n - 1]?.status !== "completed")
                          ? "Waiting for dependencies"
                          : "Queued"
                        : run.status === "review"
                          ? "Review this step before execution."
                          : run.status === "paused"
                            ? "Paused"
                            : "Waiting for worker"}
                    </p>
                  )}
                </details>
              );
            })}
          </div>
          {run.events.map((event, i) => (
            <p className="event" key={i}>
              Step {event.step} · {event.action}
              {event.note && " — " + event.note}
            </p>
          ))}
          {error && <p role="alert">{error}</p>}
          {run.status === "review" && (
            <>
              {run.kind === "prompt" && (
                <p className="notice">
                  {run.steps[run.step - 1].engine === "api"
                    ? "Approval sends the displayed inputs and reviewer guidance to OpenAI."
                    : "Codex may read workspace files and send context to its provider."}{" "}
                  Provider charges may apply.
                </p>
              )}
              <label>
                {run.kind === "prompt" ? "Reviewer guidance" : "Review note"}
                <textarea value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
              </label>
              <div className="actions">
                <Button variant="outline" disabled={busy} onClick={() => act("reject")}>
                  Reject
                </Button>
                <Button disabled={busy} onClick={() => act("approve")}>
                  Approve step
                </Button>
              </div>
            </>
          )}
          {isFinished(run.status) ? (
            <Button
              disabled={
                project?.archived ||
                run.steps.length > 8 ||
                run.steps.some((s) => s.files?.length || s.retired)
              }
              onClick={() => rerun(run)}
            >
              <RotateCcw />
              Run again
            </Button>
          ) : (
            run.status !== "review" && (
              <div className="actions">
                <Button variant="outline" disabled={busy} onClick={() => act("cancel")}>
                  Cancel run
                </Button>
                {run.status === "paused" || run.pauseRequested ? (
                  <Button disabled={busy} onClick={() => act("resume")}>
                    {run.pauseRequested ? "Undo pause" : "Resume"}
                  </Button>
                ) : (
                  (run.status === "queued" || run.completed + 1 < run.total) && (
                    <Button disabled={busy} onClick={() => act("pause")}>
                      {run.status === "running" ? "Pause after active work" : "Pause"}
                    </Button>
                  )
                )}
              </div>
            )
          )}
        </>
      )}
    </>
  );
}
