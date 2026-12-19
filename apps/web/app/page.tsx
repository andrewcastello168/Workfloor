"use client";

import { useEffect, useState } from "react";
import { Check, Cpu, LayoutGrid, ListTodo, Play, Plus, RotateCcw, Settings, X } from "lucide-react";
import {
  runners,
  templates,
  type Floor,
  type Kind,
  type Task,
  type Status,
  type TaskDetail,
  type Runner,
} from "@workfloor/shared";
import { Office, Avatar } from "@/components/office";
import { Tasks, RunnerRows, TaskIcon, Badge } from "@/components/lists";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogClose } from "@/components/ui/dialog";
import { api, useFloor } from "@/lib/live";

const views = { Overview: LayoutGrid, Tasks: ListTodo, Runners: Cpu };
type View = keyof typeof views;
type Panel =
  | { type: "create"; runner: Runner }
  | { type: "runner"; runner: Runner }
  | { type: "detail"; task: Task }
  | { type: "settings" };

function NewTask({ floor, runner, show }: { floor: Floor; runner: Runner; show: (task: Task) => void }) {
  const [assigned, setAssigned] = useState(runner);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<Kind>("types");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      className="grid gap-5"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        try {
          show(await api<Task>("tasks", { kind, title: title.trim() || undefined, runner: assigned }));
        } catch (e) {
          setError((e as Error).message);
          setBusy(false);
        }
      }}
    >
      <DialogTitle>New task</DialogTitle>
      <DialogDescription className="sr-only">
        Choose a local check and assign it to a runner.
      </DialogDescription>
      <label>
        Workspace check
        <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          {Object.entries(templates).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Task name <span className="font-normal text-muted-foreground">(optional)</span>
        <input
          value={title}
          maxLength={80}
          placeholder={templates[kind]}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <fieldset>
        <legend>Runner</legend>
        <div className="mt-2 grid grid-cols-4 gap-2">
          {runners.map((name) => (
            <button
              type="button"
              key={name}
              aria-pressed={assigned === name}
              className="pick"
              onClick={() => setAssigned(name)}
            >
              <Avatar name={name} size={36} />
              {name}
            </button>
          ))}
        </div>
      </fieldset>
      {!floor.online.includes(assigned) && (
        <p className="text-sm text-muted-foreground">This task will wait until {assigned} comes online.</p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="flex justify-end gap-2">
        <DialogClose asChild>
          <Button variant="outline">Cancel</Button>
        </DialogClose>
        <Button disabled={busy}>
          <Play />
          {busy ? "Creating…" : "Create task"}
        </Button>
      </div>
    </form>
  );
}

function Detail({ task, show }: { task: Task; show: (task: Task) => void }) {
  const [details, setDetails] = useState<TaskDetail>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let disposed = false;
    api<TaskDetail>("tasks/" + task.id)
      .then((data) => {
        if (!disposed) setDetails(data);
      })
      .catch((e) => {
        if (!disposed) setError(e.message);
      });
    return () => {
      disposed = true;
    };
  }, [task.id, task.status]);
  const status: Status = details?.finishedAt ? details.status : task.status;
  const cancel = status === "queued";
  return (
    <>
      <div className="flex items-center gap-3 pr-6">
        <TaskIcon kind={task.kind} />
        <DialogTitle>{task.title}</DialogTitle>
      </div>
      <DialogDescription className="flex flex-wrap items-center gap-2">
        <Avatar name={task.runner} size={25} />
        {task.runner}
        <Badge status={status} />
      </DialogDescription>
      <dl className="text-sm grid grid-cols-[70px_auto] gap-2">
        <dt>Check</dt>
        <dd>{templates[task.kind]}</dd>
        <dt>Created</dt>
        <dd>{new Date(task.createdAt).toLocaleString()}</dd>
      </dl>
      <div>
        <h3>Output</h3>
        <pre>
          {details?.output ||
            (cancel
              ? "Waiting for " + task.runner + "…"
              : status === "running"
                ? "Executing local check…"
                : status === "cancelled"
                  ? "Cancelled before execution."
                  : "Loading output…")}
        </pre>
      </div>
      {error && <p role="alert">{error}</p>}
      {status !== "running" && (
        <Button
          variant={cancel ? "outline" : "default"}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              setError("");
              if (cancel) {
                setDetails(await api<TaskDetail>("tasks/" + task.id + "/cancel", {}));
              } else {
                show(await api<Task>("tasks", { kind: task.kind, runner: task.runner, title: task.title }));
              }
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {cancel ? (
            <>
              <X />
              Cancel task
            </>
          ) : (
            <>
              <RotateCcw />
              Run again
            </>
          )}
        </Button>
      )}
    </>
  );
}

export default function Home() {
  const { floor, connection } = useFloor();
  const [view, setView] = useState<View>("Overview");
  const [panel, setPanel] = useState<Panel>();
  const [animate, setAnimate] = useState(true);
  useEffect(() => {
    const saved = localStorage.getItem("animate");
    setAnimate(saved ? saved === "true" : !matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);
  function show(task: Task) {
    setPanel({ type: "detail", task });
  }
  function select(runner: Runner) {
    setPanel({ type: "runner", runner });
  }
  function create(
    runner: Runner = runners.find(
      (name) => floor.online.includes(name) && !floor.active.some((task) => task.runner === name),
    ) ?? "Nova",
  ) {
    setPanel({ type: "create", runner });
  }
  const overview = view === "Overview";
  return (
    <>
      <header className="top">
        <div className="wrap">
          <button className="brand" onClick={() => setView("Overview")} aria-label="Workfloor home">
            <span className="mark">
              <b />
              <b />
              <b />
            </span>
            Workfloor
          </button>
          <nav>
            {(Object.keys(views) as View[]).map((name) => {
              const Icon = views[name];
              return (
                <button
                  key={name}
                  aria-current={view === name ? "page" : undefined}
                  onClick={() => setView(name)}
                >
                  <Icon size={17} />
                  {name}
                </button>
              );
            })}
          </nav>
          <span className="connection" role="status">
            <i className={connection === "Connected" ? "online" : ""} />
            {connection}
          </span>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Settings"
            onClick={() => setPanel({ type: "settings" })}
          >
            <Settings />
          </Button>
          <Avatar size={35} />
        </div>
      </header>
      <main className="wrap">
        <div className="heading">
          <h1>{overview ? "Office floor" : view}</h1>
          <Button onClick={() => create()}>
            <Plus strokeWidth={2.4} />
            New task
          </Button>
        </div>
        {overview && <Office floor={floor} select={select} animate={animate} />}
        {overview ? (
          <div className="cards">
            <Tasks tasks={floor.recent} select={show} more={() => setView("Tasks")} />
            <RunnerRows floor={floor} select={select} more={() => setView("Runners")} />
          </div>
        ) : view === "Tasks" ? (
          <Tasks tasks={floor.recent} select={show} />
        ) : (
          <RunnerRows floor={floor} select={select} />
        )}
      </main>
      <Dialog
        open={!!panel}
        onOpenChange={(open) => {
          if (!open) setPanel(undefined);
        }}
      >
        <DialogContent className={panel?.type === "runner" ? "runner-detail" : ""}>
          {panel?.type === "create" && <NewTask floor={floor} runner={panel.runner} show={show} />}
          {panel?.type === "detail" && (
            <Detail
              key={panel.task.id}
              show={show}
              task={floor.recent.find((t) => t.id === panel.task.id) ?? panel.task}
            />
          )}
          {panel?.type === "runner" && (
            <>
              <div className="flex items-center gap-3">
                <Avatar name={panel.runner} size={48} />
                <div>
                  <DialogTitle>{panel.runner}</DialogTitle>
                  <DialogDescription>
                    {floor.online.includes(panel.runner) ? "Online" : "Offline"} · Local runner
                  </DialogDescription>
                </div>
              </div>
              <h3>Recent tasks</h3>
              <Tasks
                compact
                tasks={floor.recent.filter((task) => task.runner === panel.runner).slice(0, 5)}
                select={show}
              />
              <Button onClick={() => create(panel.runner)}>
                <Plus />
                New task for {panel.runner}
              </Button>
            </>
          )}
          {panel?.type === "settings" && (
            <>
              <DialogTitle>Workspace settings</DialogTitle>
              <DialogDescription>
                {connection} · {floor.online.length} of 4 runners online · {floor.queued} queued
              </DialogDescription>
              <label className="flex items-center justify-between py-2">
                Office animations
                <input
                  type="checkbox"
                  checked={animate}
                  onChange={(e) => {
                    setAnimate(e.target.checked);
                    localStorage.setItem("animate", String(e.target.checked));
                  }}
                />
              </label>
              <DialogClose asChild>
                <Button>
                  <Check />
                  Done
                </Button>
              </DialogClose>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
