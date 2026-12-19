import { useEffect, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Boxes,
  Braces,
  ChevronRight,
  CircleCheck,
  CircleX,
  Clock3,
  FlaskConical,
  GitBranch,
  ListChecks,
  LoaderCircle,
  MinusCircle,
  Search,
  MessageCircleQuestion,
  CirclePause,
  Sparkles,
  Workflow,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import {
  statusLabels,
  engines,
  type Run,
  type RunStatus,
  type Task,
  type Floor,
  type Worker,
  type Usage,
  type Conversation,
} from "@workfloor/shared";
import { useQuery } from "@/lib/query";
import { Avatar } from "./office";
import { Button } from "./ui/button";

const icons: Record<Task["kind"], LucideIcon> = {
  git: GitBranch,
  overview: BookOpen,
  types: Braces,
  tests: FlaskConical,
  dependencies: Boxes,
  todos: ListChecks,
  prompt: Sparkles,
};
const statuses: Record<RunStatus, LucideIcon> = {
  queued: Clock3,
  running: LoaderCircle,
  completed: CircleCheck,
  failed: CircleX,
  cancelled: MinusCircle,
  paused: CirclePause,
  review: MessageCircleQuestion,
};

export function Badge({ status }: { status: RunStatus }) {
  const Icon = statuses[status];
  return (
    <span className={"badge " + status}>
      <Icon size={14} />
      {statusLabels[status]}
    </span>
  );
}

function ago(date: string, now: number) {
  const seconds = Math.floor((now - Date.parse(date)) / 1000);
  if (seconds < 60) return "Just now";
  if (seconds < 3600) return Math.floor(seconds / 60) + "m ago";
  if (seconds < 86400) return Math.floor(seconds / 3600) + "h ago";
  return Math.floor(seconds / 86400) + "d ago";
}

export function RunRows({
  runs,
  workers,
  show,
}: {
  runs: Run[];
  workers: Worker[];
  show: (run: Run) => void;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  return runs.map((run) => {
    const Icon = run.total > 1 ? Workflow : icons[run.kind];
    const worker = workers.find((w) => w.name === run.runner);
    return (
      <button key={run.id} className="task-row" onClick={() => show(run)}>
        <span className={"task-icon " + (run.total > 1 ? "flow" : run.kind)}>
          <Icon size={18} />
        </span>
        <span className="task-title truncate">
          {run.title}
          {run.total > 1 && (
            <small>
              {run.completed}/{run.total} complete
            </small>
          )}
        </span>
        <span className="assignee">
          <Avatar index={worker?.avatar} size={26} />
          <span className="truncate">{worker?.displayName}</span>
        </span>
        <Badge status={run.status} />
        <time dateTime={run.createdAt} title={new Date(run.createdAt).toLocaleString()}>
          {ago(run.createdAt, now)}
        </time>
      </button>
    );
  });
}

export function RunList({
  floor,
  projectId,
  show,
  more,
  create,
}: {
  floor: Floor;
  projectId: string;
  show: (run: Run) => void;
  more?: () => void;
  create: () => void;
}) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);
  const query = new URLSearchParams({ page: String(page), search, status });
  const { data, error } = useQuery<Run[]>("projects/" + projectId + "/runs?" + query, floor);
  const rows = data?.slice(0, more ? 5 : 50);
  return (
    <section className="card">
      {more ? (
        <header>
          <h2>Recent runs</h2>
          <button className="more" onClick={more}>
            View all <ArrowRight />
          </button>
        </header>
      ) : (
        <div className="filters">
          <label className="relative flex-1">
            <Search size={16} className="absolute left-3 top-3 text-muted-foreground" />
            <input
              type="search"
              aria-label="Search runs"
              placeholder="Search runs or workers"
              maxLength={80}
              value={search}
              onChange={(e) => {
                setPage(0);
                setSearch(e.target.value);
              }}
            />
          </label>
          <select
            aria-label="Run status"
            value={status}
            onChange={(e) => {
              setPage(0);
              setStatus(e.target.value);
            }}
          >
            <option value="">All statuses</option>
            {Object.entries(statusLabels).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
      )}
      {error && (
        <p className="empty" role="alert">
          {error}
        </p>
      )}
      {rows?.length ? (
        <RunRows runs={rows} workers={floor.workers} show={show} />
      ) : (
        !error && (
          <div className="empty">
            {!rows ? (
              "Loading runs…"
            ) : search || status || page ? (
              "No matching runs"
            ) : (
              <>
                <Workflow className="mx-auto mb-3 text-primary" />
                No runs in this project yet.
                <button onClick={create} className="more mx-auto mt-3">
                  Start a run <ArrowRight />
                </button>
              </>
            )}
          </div>
        )
      )}
      {!more && (page > 0 || (data && data.length > 50)) && (
        <div className="flex items-center justify-between p-4">
          <Button variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          Page {page + 1}
          <Button variant="outline" disabled={!data || data.length <= 50} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </div>
      )}
    </section>
  );
}

export function WorkerList({
  manage,
  floor,
  select,
  more,
}: {
  floor: Floor;
  select: (worker: Worker) => void;
  manage: () => void;
  more?: () => void;
}) {
  return (
    <section className={more ? "card" : "worker-grid"}>
      {more && (
        <header>
          <h2>Workers</h2>
          <button className="more" onClick={more}>
            View all <ArrowRight />
          </button>
        </header>
      )}
      {floor.workers.slice(0, more ? 4 : undefined).map((worker) => {
        const name = worker.name;
        const active = floor.active.find((t) => t.runner === name);
        const review = floor.runs.find((r) => r.runner === name && r.status === "review");
        const online = floor.online.includes(name);
        const state = review ? "Review" : !online ? "Offline" : active ? "Running" : "Idle";
        return (
          <button
            key={name}
            className={more ? "runner-row" : "card worker-card"}
            onClick={() => select(worker)}
          >
            <Avatar index={worker.avatar} size={more ? 40 : 68} />
            <span className="runner-label truncate">
              <strong>{worker.displayName}</strong>
              <small className="truncate">{review?.title ?? active?.title ?? worker.role}</small>
            </span>
            <span className="runner-state">
              <i className={review ? "attention" : !online ? "" : active ? "working" : "online"} />
              {state}
            </span>
            {more ? (
              <ChevronRight size={16} className="text-[#9da0ac]" />
            ) : (
              <span className="engine">
                {engines[active?.engine ?? worker.engine]} {(active ? active.model : worker.model) ?? ""}
              </span>
            )}
          </button>
        );
      })}
      {!more && (
        <button className="card worker-card justify-center text-primary" onClick={manage}>
          <UsersRound /> Manage team
        </button>
      )}
    </section>
  );
}

export function UsageView({ floor, projectId }: { floor: Floor; projectId: string }) {
  const planner = useQuery<Conversation>("projects/" + projectId + "/chat", floor).data?.usage;
  const report =
    planner && Number(planner.reported) > 0 ? (
      <p className="card mb-4 p-4">
        Planner usage · {Number(planner.input).toLocaleString()} input and{" "}
        {Number(planner.output).toLocaleString()} output tokens reported across {planner.reported} responses.
        Tracked separately from worker steps.
      </p>
    ) : null;
  const { data, error } = useQuery<Usage[]>("projects/" + projectId + "/usage", floor);
  if (!data) return <p className="empty">{error || "Loading usage…"}</p>;
  if (!data.length)
    return (
      <>
        {report}
        <p className="card empty">Worker usage will appear after a step finishes.</p>
      </>
    );
  const sum = (field: "attempts" | "completed" | "failed" | "milliseconds" | "metered") =>
    data.reduce((total, row) => total + row[field], 0);
  const tokens = data.reduce((total, row) => total + (row.inputTokens ?? 0) + (row.outputTokens ?? 0), 0);
  const seconds = (ms: number) => (ms / 1000).toLocaleString(undefined, { maximumFractionDigits: 2 }) + "s";
  return (
    <>
      {report}
      <div className="totals">
        {[
          [sum("attempts"), "Executed steps"],
          [sum("completed"), "Completed"],
          [seconds(sum("milliseconds")), "Execution time"],
          [sum("metered") ? tokens.toLocaleString() : "—", "Reported tokens"],
        ].map(([value, label]) => (
          <div className="card" key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <section className="card overflow-x-auto">
        <table>
          <thead>
            <tr>
              {["Worker", "Execution", "Steps", "Failed", "Time", "Input tokens", "Output tokens"].map(
                (label) => (
                  <th key={label}>{label}</th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {data.map((row) => {
              const worker = floor.workers.find((w) => w.name === row.runner);
              return (
                <tr key={[row.runner, row.engine, row.model].join("-")}>
                  <td>
                    <span className="flex items-center gap-2">
                      <Avatar index={worker?.avatar} />
                      {worker?.displayName}
                    </span>
                  </td>
                  <td>
                    {engines[row.engine]} {row.model}
                  </td>
                  <td>{row.attempts}</td>
                  <td>{row.failed}</td>
                  <td>{seconds(row.milliseconds)}</td>
                  <td>{row.inputTokens ?? "—"}</td>
                  <td>{row.outputTokens ?? "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <p className="mt-3 text-sm text-muted-foreground">
        All time · {sum("metered")} of {sum("attempts")} executed steps reported token usage.
      </p>
    </>
  );
}
