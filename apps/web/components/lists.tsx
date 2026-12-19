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
  type LucideIcon,
} from "lucide-react";
import { runners, type Task, type Floor, type Runner, type Kind, type Status } from "@workfloor/shared";
import { Avatar } from "./office";

const icons: Record<Kind, LucideIcon> = {
  git: GitBranch,
  overview: BookOpen,
  types: Braces,
  tests: FlaskConical,
  dependencies: Boxes,
  todos: ListChecks,
};

const statuses: Record<Status, LucideIcon> = {
  queued: Clock3,
  running: LoaderCircle,
  completed: CircleCheck,
  failed: CircleX,
  cancelled: MinusCircle,
};

export function TaskIcon({ kind }: { kind: Kind }) {
  const Icon = icons[kind];
  return (
    <span className={"task-icon " + kind}>
      <Icon size={18} />
    </span>
  );
}

export function Badge({ status }: { status: Status }) {
  const Icon = statuses[status];
  return (
    <span className={"badge " + status}>
      <Icon size={14} />
      {status}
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

export function Tasks({
  tasks,
  select,
  more,
  compact = false,
}: {
  tasks: Task[];
  select: (task: Task) => void;
  more?: () => void;
  compact?: boolean;
}) {
  const [now, setNow] = useState(Date.now);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  const filtered = tasks.filter(
    (task) =>
      (!status || task.status === status) &&
      (task.title + " " + task.runner).toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <section className="card">
      {more ? (
        <header>
          <h2>Recent tasks</h2>
          <button className="more" onClick={more}>
            View all <ArrowRight />
          </button>
        </header>
      ) : (
        !compact && (
          <div className="filters">
            <label className="relative flex-1">
              <Search size={16} className="absolute left-3 top-3 text-muted-foreground" />
              <input
                type="search"
                aria-label="Search tasks"
                placeholder="Search tasks or runners"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <select aria-label="Task status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              {Object.keys(statuses).map((s) => (
                <option key={s} value={s}>
                  {s[0].toUpperCase() + s.slice(1)}
                </option>
              ))}
            </select>
          </div>
        )
      )}
      {filtered.slice(0, more ? 5 : 100).map((task) => (
        <button key={task.id} className="task-row" onClick={() => select(task)}>
          <TaskIcon kind={task.kind} />
          <span className="task-title truncate">{task.title}</span>
          <span className="assignee">
            <Avatar name={task.runner} size={24} />
            {task.runner}
          </span>
          <Badge status={task.status} />
          <time dateTime={task.createdAt} title={new Date(task.createdAt).toLocaleString()}>
            {ago(task.createdAt, now)}
          </time>
        </button>
      ))}
      {!filtered.length && <p className="empty">{tasks.length ? "No matching tasks" : "No tasks yet"}</p>}
    </section>
  );
}

export function RunnerRows({
  floor,
  select,
  more,
}: {
  floor: Floor;
  select: (name: Runner) => void;
  more?: () => void;
}) {
  return (
    <section className="card">
      {more && (
        <header>
          <h2>Runners</h2>
          <button className="more" onClick={more}>
            View all <ArrowRight />
          </button>
        </header>
      )}
      {runners.map((name) => {
        const active = floor.active.find((t) => t.runner === name);
        const online = floor.online.includes(name);
        const latest = floor.recent.find((task) => task.runner === name && task.finishedAt);
        const idle = latest ? "Last · " + latest.title : "Ready for tasks";
        return (
          <button key={name} className="runner-row" onClick={() => select(name)}>
            <Avatar name={name} size={40} />
            <span className="runner-label">
              <strong>{name}</strong>
              <small className="truncate">
                {online ? (active?.title ?? idle) : "Waiting for local runner"}
              </small>
            </span>
            <span className="runner-state">
              <i className={!online ? "" : active ? "working" : "online"} />
              {!online ? "Offline" : active ? "Running" : "Idle"}
            </span>
            <ChevronRight size={16} className="text-[#9da0ac]" />
          </button>
        );
      })}
    </section>
  );
}
