import { useEffect, useRef, useState } from "react";
import {
  Layers3,
  ChevronRight,
  FolderGit2,
  Folder,
  Monitor,
  Minus,
  Plus,
  Maximize2,
  Minimize2,
} from "lucide-react";
import {
  engines,
  isFinished,
  providers,
  type Project,
  type Floor,
  type Worker,
  type Run,
  type Coordinator,
  type Capabilities,
} from "@workfloor/shared";
import { drawCharacter } from "@/lib/art/characters";
import { useAction } from "@/lib/query";
import { api } from "@/lib/live";
import { Office, Avatar } from "./office";
import { Button } from "./ui/button";
import { DialogTitle, DialogDescription } from "./ui/dialog";
import { Badge } from "./lists";

export const onlineCaps = (floor: Floor): Capabilities =>
  floor.capabilities ?? { roots: [], api: [], cli: [] };
export function meter(floor: Floor, id?: string | null) {
  const rows = (floor.totals ?? []).filter((x) => id === undefined || id === x.projectId);
  const value = rows.reduce((n, r) => n + Number(r.tokens), 0);
  return rows.some((r) => r.tokens != null)
    ? value.toLocaleString() + " reported tokens"
    : "No tokens reported";
}
export function CoordinatorEditor({
  id,
  profile,
  caps,
  close,
}: {
  id: string;
  profile: Coordinator;
  caps: Capabilities;
  close: () => void;
}) {
  const { busy, error, submit } = useAction();
  const options = providers.flatMap((engine) => (caps[engine] ?? []).map((model) => ({ engine, model })));
  const key = (p: Coordinator["planner"]) => (p ? p.engine + "/" + p.model : "");
  const [avatar, set] = useState(profile.avatar);
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        void submit(async () => {
          await api(
            "coordinators/" + id,
            {
              avatar,
              displayName: data.get("name"),
              instructions: data.get("instructions"),
              planner: options.find((v) => key(v) === data.get("model")) ?? null,
            },
            "PATCH",
          );
          close();
        });
      }}
    >
      <DialogTitle>{id === "director" ? "AI Director" : "Team Lead"}</DialogTitle>
      <DialogDescription>
        {id === "director"
          ? "Uses project and run summaries. The Director has no execution permissions."
          : "Plans work for this project. Team and task changes require approval."}
      </DialogDescription>
      <div className="flex justify-between">
        {[0, 1, 2, 3, 4].map((n) => (
          <button
            className="pick"
            type="button"
            key={n}
            aria-label={"Avatar " + (n + 1)}
            aria-pressed={avatar === n}
            onClick={() => set(n)}
          >
            <Avatar index={n} size={38} />
          </button>
        ))}
      </div>
      <label>
        Name
        <input name="name" defaultValue={profile.displayName} maxLength={18} required />
      </label>
      <label>
        Runtime and model
        <select name="model" defaultValue={key(profile.planner)}>
          <option value="">Use default AI planner</option>
          {profile.planner && !options.some((p) => key(p) === key(profile.planner)) && (
            <option disabled value={key(profile.planner)}>
              Unavailable · {profile.planner.model}
            </option>
          )}
          {options.map((p) => (
            <option key={key(p)} value={key(p)}>
              {engines[p.engine]} · {p.model}
            </option>
          ))}
        </select>
      </label>
      <label>
        Instructions
        <textarea name="instructions" maxLength={1500} defaultValue={profile.instructions} />
      </label>
      {error && <p role="alert">{error}</p>}
      <Button disabled={busy}>Save profile</Button>
    </form>
  );
}

export function Overview({
  floor,
  open,
  show,
}: {
  floor: Floor;
  open: (p: Project) => void;
  show: (r: Run) => void;
}) {
  const projects = floor.projects.filter((p) => !p.archived);
  const recent = [...floor.runs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 4);
  return (
    <div className="overview">
      <section className="card">
        <header>
          <h2>Your projects</h2>
          <button className="more" onClick={() => (location.hash = "Projects")}>
            View all
          </button>
        </header>
        {projects.map((p) => {
          const run = floor.runs.find((r) => r.projectId === p.id && !isFinished(r.status));
          const Icon = p.source === "github" ? FolderGit2 : Folder;
          return (
            <button key={p.id} className="hq-row" aria-label={"Open " + p.name} onClick={() => open(p)}>
              <span className="tile">
                <Icon size={19} />
              </span>
              <span>
                <strong>{p.name} HQ</strong>
                <small>
                  {p.lead.displayName} · {p.team.length + 1} {p.team.length ? "members" : "member"} ·{" "}
                  {workspaceLabel(p)}
                </small>
              </span>
              {run ? <Badge status={run.status} /> : <span className="standby">Standby</span>}
              <ChevronRight size={17} />
            </button>
          );
        })}
      </section>
      <section className="card">
        <header>
          <h2>Recent runs</h2>
        </header>
        {recent.length === 0 ? (
          <p className="empty">Open a project to plan your first run.</p>
        ) : (
          recent.map((r) => (
            <button key={r.id} className="hq-row" onClick={() => show(r)}>
              <span className="tile">
                <Layers3 size={18} />
              </span>
              <span>
                <strong>{r.title}</strong>
                <small>
                  {floor.projects.find((p) => p.id === r.projectId)?.name} ·{" "}
                  {new Date(r.createdAt).toLocaleString()}
                </small>
              </span>
              <Badge status={r.status} />
              <ChevronRight size={17} />
            </button>
          ))
        )}
      </section>
    </div>
  );
}
export function Metrics({ floor }: { floor: Floor }) {
  const projects = floor.projects.filter((p) => !p.archived);
  return (
    <div className="metrics">
      {[
        ["Projects", projects.length, "Across your workspace"],
        ["Team members", projects.reduce((a, p) => a + p.team.length + 1, 0), "Including Team Leads"],
        ["Working now", floor.active.length, "Active worker tasks"],
        [
          "Total tokens",
          meter(floor).replace(" reported tokens", "").replace("No tokens reported", "—"),
          "Reported by providers",
        ],
      ].map(([k, v, h]) => (
        <div className="card" key={k}>
          <small>{k}</small>
          <strong>{v}</strong>
          <small>{h}</small>
        </div>
      ))}
    </div>
  );
}
export function workspaceLabel(p: Project) {
  return p.repository ?? (p.source === "empty" ? "Private Git workspace" : p.workspace);
}
export function ProjectMeta({ project, floor }: { project: Project; floor: Floor }) {
  const online = onlineCaps(floor).roots.includes(project.workspace);
  return (
    <div className="project-meta">
      <span>
        <FolderGit2 size={15} />
        {workspaceLabel(project)}
      </span>
      {project.branch && <span>{project.branch}</span>}
      <span>
        <Monitor size={15} />
        {online ? "Runner connected" : "Runner offline"}
      </span>
      <small>{meter(floor, project.id)}</small>
    </div>
  );
}

const stages = [
  {
    name: "Starter HQ",
    h: 477,
    offset: 0,
    rooms: [
      ["Planning", 27, 18],
      ["Workspace", 75, 20],
      ["Lounge", 49, 49],
    ],
    seats: [
      [23, 44],
      [73, 45],
      [85, 45],
      [74, 70],
      [87, 70],
    ],
  },
  {
    name: "Studio HQ",
    h: 492,
    offset: 477,
    rooms: [
      ["Planning", 25, 12],
      ["Engineering", 74, 12],
      ["Creative", 22, 56],
      ["QA", 78, 56],
    ],
    seats: [
      [20, 38],
      [32, 41],
      [74, 29],
      [87, 29],
      [87, 77],
      [18, 78],
      [31, 78],
      [74, 77],
      [50, 52],
    ],
  },
  {
    name: "Expanded HQ",
    h: 567,
    offset: 969,
    rooms: [
      ["Planning", 24, 10],
      ["Engineering", 72, 10],
      ["Design Studio", 22, 52],
      ["QA Lab", 79, 53],
      ["Lounge", 51, 72],
    ],
    seats: [
      [18, 28],
      [30, 28],
      [65, 22],
      [77, 22],
      [89, 22],
      [18, 72],
      [30, 72],
      [72, 72],
      [86, 72],
      [50, 58],
      [10, 46],
      [35, 46],
      [66, 40],
      [79, 40],
      [91, 40],
      [10, 87],
      [32, 87],
      [66, 86],
      [87, 86],
      [50, 86],
    ],
  },
];
export function stageFor(count: number) {
  return stages[count <= 5 ? 0 : count <= 9 ? 1 : 2];
}
export function roomStyle(s: (typeof stages)[number]) {
  return {
    aspectRatio: "1024/" + s.h,
    backgroundImage: "url(/headquarters.png)",
    backgroundSize: "100% auto",
    backgroundPosition: "center " + (s.offset * 100) / (1536 - s.h) + "%",
  };
}
function Character({
  avatar,
  name,
  role,
  state,
  select,
  animate,
  pos,
  index,
}: {
  avatar: number;
  name: string;
  role: string;
  state: string;
  select: () => void;
  animate: boolean;
  pos: number[];
  index: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null),
    wave = useRef(0);
  const busy = state === "Working" || state === "Planning";
  useEffect(() => {
    const draw = () => {
      if (ref.current)
        drawCharacter(
          ref.current,
          avatar,
          busy,
          animate && Date.now() < wave.current,
          animate ? Date.now() + index * 109 : 0,
        );
    };
    draw();
    if (animate) {
      const timer = setInterval(draw, 155);
      return () => clearInterval(timer);
    }
  }, [avatar, busy, animate, index]);
  return (
    <button
      className={
        "agent " + (animate ? "animated " : "") + (busy ? "doing" : state === "Review" ? "attention" : "")
      }
      style={{ left: pos[0] + "%", top: pos[1] + "%", animationDelay: -(index % 7) * 0.32 + "s" }}
      aria-label={"Inspect " + name + " · " + role + " · " + state}
      title={name + " · " + role + " · " + state}
      onFocus={() => (wave.current = Date.now() + 900)}
      onPointerEnter={() => (wave.current = Date.now() + 900)}
      onClick={select}
    >
      <span>{name}</span>
      <canvas width={19} height={27} ref={ref} />
    </button>
  );
}
export function VirtualOffice({
  project,
  floor,
  animate,
  select,
  show,
  editLead,
}: {
  project: Project;
  floor: Floor;
  animate: boolean;
  select: (w: Worker) => void;
  show: (id: string) => void;
  editLead: () => void;
}) {
  const [legacy, toggle] = useState(false),
    [zoom, scale] = useState(1),
    [big, expand] = useState(false),
    [area, move] = useState(0);
  const holder = useRef<HTMLDivElement>(null);
  const all = floor.workers.length + 1;
  const levels = Math.ceil(all / 20),
    current = Math.min(area, levels - 1);
  const stage = stageFor(Math.max(project.capacity, all));
  const runs = floor.runs.filter((r) => !isFinished(r.status));
  useEffect(() => {
    function exit(e: KeyboardEvent) {
      if (e.key === "Escape" && !document.querySelector('[role="dialog"]')) expand(false);
    }
    document.addEventListener("keydown", exit);
    return () => document.removeEventListener("keydown", exit);
  }, []);
  const people = [
    {
      ...project.lead,
      name: "lead",
      role: "Team Lead",
      state: floor.planning?.includes(project.id) ? "Planning" : "Standby",
      select: editLead,
    },
    ...floor.workers.map((w) => {
      const task = floor.active.find((t) => t.runner === w.name);
      const review = runs.find((r) => r.runner === w.name && r.status === "review");
      const online = floor.online.includes(w.name);
      return {
        ...w,
        state: review ? "Review" : online && task ? "Working" : online ? "Standby" : "Offline",
        select: () => select(w),
      };
    }),
  ];
  if (legacy)
    return (
      <div>
        <button className="more mb-2" onClick={() => toggle(false)}>
          Back to HQ
        </button>
        <Office floor={floor} animate={animate} select={select} show={show} />
      </div>
    );
  return (
    <section className={"card atrium" + (big ? " cinema" : "")}>
      <div className="world">
        <div className="pan" ref={holder} tabIndex={0} role="region" aria-label="Virtual headquarters">
          <div
            className="blueprint"
            style={{
              ...roomStyle(stage),
              width: zoom * 100 + "%",
              minWidth: zoom * (stage === stages[2] ? 640 : stage === stages[1] ? 480 : 330),
            }}
          >
            {stage.rooms.map(([label, x, y]) => (
              <span className="room-tag" key={label} style={{ left: x + "%", top: y + "%" }}>
                {label}
              </span>
            ))}
            {people.slice(current * 20, current * 20 + 20).map((w, i) => (
              <Character
                key={w.name}
                name={w.displayName}
                avatar={w.avatar}
                role={w.role}
                state={w.state}
                select={w.select}
                animate={animate}
                pos={stage.seats[i]}
                index={i}
              />
            ))}
          </div>
        </div>
        <div className="office-flags">
          <span>
            {all} {all === 1 ? "member" : "members"}
          </span>
          <span>{stage.name}</span>
        </div>
        <div className="office-tools">
          {levels > 1 && (
            <select aria-label="Office floor" value={current} onChange={(e) => move(Number(e.target.value))}>
              {Array.from({ length: levels }, (_, i) => (
                <option key={i} value={i}>
                  Floor {i + 1}
                </option>
              ))}
            </select>
          )}
          <button disabled={zoom <= 1} aria-label="Zoom out" onClick={() => scale((z) => z - 0.5)}>
            <Minus />
          </button>
          <button disabled={zoom >= 2.5} aria-label="Zoom in" onClick={() => scale((z) => z + 0.5)}>
            <Plus />
          </button>
          <button aria-label={big ? "Exit expanded view" : "Expand office"} onClick={() => expand(!big)}>
            {big ? <Minimize2 /> : <Maximize2 />}
          </button>
        </div>
      </div>
      <footer>
        <div>
          <strong>Virtual office</strong>
          <small>{workspaceLabel(project)}</small>
        </div>
        <span>
          {runs.length
            ? runs.reduce((n, r) => n + r.completed, 0) +
              "/" +
              runs.reduce((n, r) => n + r.total, 0) +
              " tasks"
            : "No active run"}
        </span>
        <button className="more" onClick={() => toggle(true)}>
          Loft / Classic
        </button>
      </footer>
    </section>
  );
}
