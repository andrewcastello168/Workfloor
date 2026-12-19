import { useState } from "react";
import { Archive, Check, ChevronRight, Pencil, Plus, RotateCcw, FolderKanban } from "lucide-react";
import {
  defaultProject,
  engines,
  type Engine,
  type Floor,
  type Runner,
  type Project,
  type Run,
  type Worker,
  type WorkerInput,
} from "@workfloor/shared";
import { api } from "@/lib/live";
import { useQuery, useAction } from "@/lib/query";
import { Avatar } from "./office";
import { RunRows } from "./lists";
import { Button } from "./ui/button";
import { DialogTitle, DialogDescription } from "./ui/dialog";

export function Projects({
  floor,
  current,
  choose,
}: {
  floor: Floor;
  current: Project;
  choose: (project: Project) => void;
}) {
  const [edit, setEdit] = useState<Project | null>();
  const { submit, busy, error } = useAction();
  const roots = Array.from(new Set(["default", ...floor.workers.flatMap((w) => w.capabilities.roots)]));
  if (edit !== undefined)
    return (
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const data = Object.fromEntries(new FormData(e.currentTarget));
          void submit(async () =>
            choose(
              await api<Project>(edit ? "projects/" + edit.id : "projects", data, edit ? "PATCH" : "POST"),
            ),
          );
        }}
      >
        <DialogTitle>{edit ? "Edit project" : "New project"}</DialogTitle>
        <DialogDescription>Runs and usage stay grouped by project.</DialogDescription>
        <label>
          Project name
          <input name="name" required maxLength={42} defaultValue={edit?.name} />
        </label>
        <label>
          Description
          <textarea name="description" maxLength={250} defaultValue={edit?.description} />
        </label>
        {!edit && (
          <label>
            Runner workspace
            <select name="workspace">
              {roots.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
            <small>
              Workspace aliases come from the local runner. Projects using the same alias share files.
            </small>
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <Button type="button" variant="outline" onClick={() => setEdit(undefined)}>
            Back
          </Button>
          <Button disabled={busy}>{edit ? "Save changes" : "Create project"}</Button>
        </div>
      </form>
    );
  return (
    <>
      <DialogTitle>Projects</DialogTitle>
      <DialogDescription>Switch projects or manage local workspaces.</DialogDescription>
      <div className="divide-y">
        {floor.projects.map((p) => (
          <div key={p.id} className="flex items-center gap-1 py-2">
            <button
              className="flex min-w-0 flex-1 items-center gap-3 py-1 text-left"
              disabled={p.archived}
              onClick={() => choose(p)}
            >
              <FolderKanban size={19} className="shrink-0 text-primary" />
              <span className="min-w-0 flex-1">
                <strong className="block truncate">{p.name}</strong>
                <small className="block truncate text-muted-foreground">
                  {p.archived ? "Archived" : p.description || p.workspace}
                </small>
              </span>
              {current.id === p.id && <Check size={16} />}
            </button>
            {!p.archived && (
              <Button size="icon" variant="ghost" aria-label={"Edit " + p.name} onClick={() => setEdit(p)}>
                <Pencil />
              </Button>
            )}
            {p.id !== defaultProject && (
              <Button
                disabled={busy}
                size="icon"
                variant="ghost"
                aria-label={(p.archived ? "Restore " : "Archive ") + p.name}
                onClick={() =>
                  submit(async () => {
                    await api("projects/" + p.id, { archived: !p.archived }, "PATCH");
                    if (p.id === current.id)
                      choose(floor.projects.find((item) => item.id === defaultProject)!);
                  })
                }
              >
                {p.archived ? <RotateCcw /> : <Archive />}
              </Button>
            )}
          </div>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      <Button onClick={() => setEdit(null)}>
        <Plus />
        New project
      </Button>
    </>
  );
}

export function WorkerPanel({
  worker,
  floor,
  start,
  show,
  close,
}: {
  worker: Worker;
  floor: Floor;
  start: (runner: Runner) => void;
  show: (run: Run) => void;
  close: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const { data, error } = useQuery<WorkerInput>("workers/" + worker.name);
  const assigned = floor.runs.filter((run) => run.runner === worker.name);
  if (editing && data) return <Customize worker={worker} defaults={data} close={close} />;
  return (
    <>
      <div className="flex items-center gap-3 pr-6">
        <Avatar index={worker.avatar} size={56} />
        <div className="min-w-0">
          <DialogTitle>{worker.displayName}</DialogTitle>
          <DialogDescription className="break-words">
            {worker.role} · {floor.online.includes(worker.name) ? "Online" : "Offline"}
          </DialogDescription>
        </div>
      </div>
      <button
        className="flex items-center gap-3 rounded-xl border p-3 text-left hover:bg-muted"
        disabled={!data}
        aria-label="Customize worker"
        onClick={() => setEditing(true)}
      >
        <Pencil size={16} />
        <span className="min-w-0 flex-1">
          Customize worker{" "}
          <small className="block truncate text-muted-foreground">
            {engines[worker.engine]} {worker.model}
          </small>
        </span>
        <ChevronRight size={16} />
      </button>
      {error && <p role="alert">{error}</p>}
      {assigned.length > 0 && (
        <>
          <h3>Latest project runs</h3>
          <div className="card">
            <RunRows runs={assigned.slice(0, 4)} workers={floor.workers} show={show} />
          </div>
        </>
      )}
      <Button
        disabled={!floor.workers.some((w) => w.name === worker.name)}
        onClick={() => start(worker.name)}
      >
        <Plus />
        New run for {worker.displayName}
      </Button>
    </>
  );
}

function Customize({
  worker,
  defaults,
  close,
}: {
  worker: Worker;
  defaults: WorkerInput;
  close: () => void;
}) {
  const [avatar, setAvatar] = useState(defaults.avatar);
  const [engine, setEngine] = useState<Engine>(defaults.engine);
  const { busy, error, submit } = useAction();
  const choices = engine === "local" ? [] : worker.capabilities[engine];
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const form = Object.fromEntries(new FormData(e.currentTarget));
        void submit(async () => {
          await api(
            "workers/" + worker.name,
            { ...form, avatar, engine, model: form.model || null },
            "PATCH",
          );
          close();
        });
      }}
    >
      <DialogTitle>Customize worker</DialogTitle>
      <DialogDescription>
        This profile is shared across assigned projects. Changes apply to new runs.
      </DialogDescription>
      <fieldset>
        <legend>Appearance</legend>
        <div className="mt-2 grid grid-cols-5 gap-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <button
              type="button"
              key={i}
              aria-label={"Avatar " + (i + 1)}
              aria-pressed={i === avatar}
              className="pick"
              onClick={() => setAvatar(i)}
            >
              <Avatar index={i} size={40} />
            </button>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <label>
          Name
          <input name="displayName" required maxLength={18} defaultValue={defaults.displayName} />
        </label>
        <label>
          Role
          <input name="role" required maxLength={48} defaultValue={defaults.role} />
        </label>
      </div>
      <label>
        AI instructions
        <textarea
          name="instructions"
          placeholder="Focus on…"
          maxLength={1500}
          defaultValue={defaults.instructions}
        />
      </label>
      <label>
        Execution
        <select value={engine} onChange={(e) => setEngine(e.target.value as Engine)}>
          {Object.entries(engines).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {engine !== "local" &&
        (choices.length ? (
          <label>
            Model
            <select key={engine} name="model" defaultValue={defaults.model ?? choices[0]}>
              {choices.map((model) => (
                <option key={model}>{model}</option>
              ))}
            </select>
          </label>
        ) : (
          <p className="notice">
            Configure{" "}
            {engine === "cli"
              ? "WORKFLOOR_CODEX_BIN and WORKFLOOR_CLI_MODELS"
              : "OPENAI_API_KEY and WORKFLOOR_API_MODELS"}{" "}
            on the runner and restart it to enable this provider.
          </p>
        ))}
      {error && <p role="alert">{error}</p>}
      <Button disabled={busy || (engine !== "local" && !choices.length)}>Save changes</Button>
    </form>
  );
}

export function Team({ project, floor, close }: { project: Project; floor: Floor; close: () => void }) {
  const { error, busy, submit } = useAction();
  const [remove, setRemove] = useState<Worker>();
  const other = floor.workers.filter((w) => !project.team.includes(w.name));
  const change = (body: unknown) =>
    submit(async () => {
      await api("projects/" + project.id + "/team", body);
      close();
    });
  return (
    <>
      <DialogTitle>{project.name} team</DialogTitle>
      <DialogDescription>
        Keep the starter team or bring in another specialist. Profiles can work across projects.
      </DialogDescription>
      {remove ? (
        <>
          <p>
            Remove {remove.displayName} from this project? Run history stays available. Workers with
            unfinished tasks must stay assigned.
          </p>
          <div className="actions">
            <Button variant="outline" onClick={() => setRemove(undefined)}>
              Back
            </Button>
            <Button disabled={busy} onClick={() => change({ action: "remove", worker: remove.name })}>
              Confirm removal
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="divide-y">
            {floor.workers
              .filter((w) => project.team.includes(w.name))
              .map((w) => (
                <div key={w.name} className="flex gap-3 py-2 items-center">
                  <Avatar index={w.avatar} />
                  <span className="flex-1 truncate">
                    {w.displayName} · {w.role}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={"Remove " + w.displayName}
                    disabled={project.team.length <= 1 || busy}
                    onClick={() => setRemove(w)}
                  >
                    Remove
                  </Button>
                </div>
              ))}
          </div>
          {other.length > 0 && (
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void change({ action: "add", worker: new FormData(e.currentTarget).get("worker") });
              }}
            >
              <label className="flex-1">
                Existing worker
                <select name="worker">
                  {other.map((w) => (
                    <option key={w.name} value={w.name}>
                      {w.displayName}
                    </option>
                  ))}
                </select>
              </label>
              <Button disabled={busy} variant="outline">
                Add to team
              </Button>
            </form>
          )}
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void change({
                action: "create",
                profile: {
                  ...Object.fromEntries(new FormData(e.currentTarget)),
                  avatar: project.team.length % 5,
                  instructions: "",
                  engine: "local",
                  model: null,
                },
              });
            }}
          >
            <div className="grid grid-cols-2 gap-2">
              <label>
                Name
                <input required name="displayName" maxLength={18} placeholder="Emma" />
              </label>
              <label>
                Role
                <input required name="role" maxLength={48} placeholder="Security engineer" />
              </label>
            </div>
            <Button disabled={busy}>
              <Plus />
              Create worker
            </Button>
          </form>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
