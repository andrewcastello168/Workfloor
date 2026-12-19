import { useState } from "react";
import { ChevronRight, Pencil, Plus } from "lucide-react";
import {
  type Capabilities,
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
  edit,
  choose,
}: {
  floor: Floor;
  edit?: Project;
  choose: (project: Project) => void;
}) {
  const { submit, busy, error } = useAction();
  const roots = Array.from(new Set(["default", ...floor.workers.flatMap((w) => w.capabilities.roots)]));
  const repos = floor.workers.flatMap((w) => w.capabilities.repositories ?? []);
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
              <option key={r} value={r}>
                {r} · {repos.includes(r) ? "Git repository" : "Local folder"}
              </option>
            ))}
          </select>
          <small>
            Choose a repository or folder registered on the local runner. Use a new empty folder for a fresh
            start. Projects sharing a folder share files.
          </small>
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <Button disabled={busy}>{edit ? "Save changes" : "Create project"}</Button>
      </div>
    </form>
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
  if (editing && data)
    return (
      <Customize
        capabilities={worker.capabilities}
        defaults={data}
        save={async (profile) => {
          await api("workers/" + worker.name, profile, "PATCH");
          close();
        }}
      />
    );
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

export function Customize({
  capabilities,
  defaults,
  save,
  draft = false,
}: {
  capabilities: Capabilities;
  defaults: WorkerInput;
  save: (profile: WorkerInput) => Promise<void>;
  draft?: boolean;
}) {
  const [avatar, setAvatar] = useState(defaults.avatar);
  const [engine, setEngine] = useState<Engine>(defaults.engine);
  const [id, setId] = useState(defaults.model ?? "");
  const { busy, error, submit } = useAction();
  const choices = engine === "local" ? [] : (capabilities[engine] ?? []);
  const efforts = capabilities.efforts?.[engine + "/" + id] ?? [];
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const field = (name: string) => String(form.get(name) ?? "").trim();
        void submit(() =>
          save({
            displayName: field("displayName"),
            role: field("role"),
            instructions: field("instructions"),
            avatar,
            engine,
            model: engine === "local" ? null : id,
            effort: (field("effort") || null) as WorkerInput["effort"],
            permissions: { checks: form.has("checks"), edits: form.has("edits") },
          }),
        );
      }}
    >
      <DialogTitle>{draft ? "Edit proposed worker" : "Customize worker"}</DialogTitle>
      <DialogDescription>
        {draft
          ? "These changes apply to this proposal. Review the new card before approval."
          : "This profile is shared across assigned projects. Changes apply to new runs."}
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
        <select
          value={engine}
          onChange={(e) => {
            const runtime = e.target.value as Engine;
            setEngine(runtime);
            setId(runtime === "local" ? "" : (capabilities[runtime]?.[0] ?? ""));
          }}
        >
          {Object.entries(engines).map(([key, label]) => (
            <option key={key} value={key}>
              {key === "custom" && capabilities.gateway ? capabilities.gateway.name + " · Custom API" : label}
            </option>
          ))}
        </select>
      </label>
      {engine !== "local" &&
        (choices.length ? (
          <label>
            Model
            <select required value={id} onChange={(e) => setId(e.target.value)}>
              {!choices.includes(id) && (
                <option value={id} disabled>
                  Choose an enabled model
                </option>
              )}
              {choices.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
        ) : (
          <p className="notice">Enable a model for {engines[engine]} in Settings first.</p>
        ))}
      {engine !== "local" && (
        <label>
          Reasoning effort
          <select
            name="effort"
            key={engine + id}
            defaultValue={engine === defaults.engine && id === defaults.model ? (defaults.effort ?? "") : ""}
            disabled={!efforts.length}
          >
            <option value="">Provider default</option>
            {efforts.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      )}
      <fieldset className="space-y-2">
        <legend>Permissions</legend>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="checks" defaultChecked={defaults.permissions?.checks ?? true} />
          Run tests and type checks
        </label>
        {engine !== "local" && (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              name="edits"
              disabled={!capabilities.coding}
              defaultChecked={defaults.permissions?.edits ?? false}
            />
            Edit approved files in checkpoints
          </label>
        )}
        <small>
          Local checks always run locally. Provider prompts and edits still require step approval.
        </small>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <div className="sticky bottom-0 -my-2 bg-white py-2">
        <Button className="w-full" disabled={busy || (engine !== "local" && !choices.includes(id))}>
          {draft ? "Update proposal" : "Save changes"}
        </Button>
      </div>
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
                      {w.displayName} · {w.role} · {w.name.slice(0, 6)}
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
