"use client";

import { useEffect, useState } from "react";
import {
  ChartColumn,
  Home as House,
  Bell,
  ArrowLeft,
  FolderKanban,
  Plus,
  Settings,
  Users,
  MessageCircleQuestion,
} from "lucide-react";
import {
  defaultProject,
  type Runner,
  type Worker,
  type Run,
  type RunDetail,
  type Project,
} from "@workfloor/shared";
import { ProjectHome } from "@/components/projects";
import { SettingsPage } from "@/components/settings";
import { Timeline } from "@/components/activity";
import { Chat } from "@/components/chat";
import {
  Overview,
  ProjectMeta,
  Metrics,
  VirtualOffice,
  onlineCaps,
  CoordinatorEditor,
  meter,
} from "@/components/headquarters";
import { Library } from "@/components/library";
import { Avatar } from "@/components/office";
import { RunList, WorkerList, UsageView } from "@/components/lists";
import { WorkerPanel, Projects, Team } from "@/components/manage";
import { Composer, Inspector } from "@/components/runs";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useFloor } from "@/lib/live";

const views = { HQ: House, Projects: FolderKanban, Workers: Users, Usage: ChartColumn, Settings };
type View = keyof typeof views | "Studio" | "Runs";
type Panel =
  | { type: "create"; runner: Runner; copy?: RunDetail }
  | { type: "worker"; worker: Worker }
  | { type: "run"; id: string }
  | { type: "project"; edit?: Project }
  | { type: "team" }
  | { type: "coordinator"; id: string };

export default function Home() {
  const { floor, connection } = useFloor();
  const [view, setView] = useState<View>("HQ");
  const [tab, setTab] = useState("Team Lead");
  const [panel, setPanel] = useState<Panel>();
  const [projectId, setProjectId] = useState(defaultProject);
  const [selected, setSelected] = useState<Project>();
  const [drafts, updateDraft] = useState<Record<string, string>>({});
  const [animate, setAnimate] = useState(true);
  useEffect(() => {
    const navigate = () => {
      const [hash, id] = location.hash.slice(1).split("/");
      if (id) setProjectId(id);
      setView(Object.hasOwn(views, hash) || hash === "Studio" || hash === "Runs" ? (hash as View) : "HQ");
      setPanel(undefined);
      setTab("Team Lead");
    };
    setProjectId(localStorage.getItem("projectId") ?? defaultProject);
    navigate();
    window.addEventListener("hashchange", navigate);
    const saved = localStorage.getItem("animate");
    setAnimate(saved ? saved === "true" : !matchMedia("(prefers-reduced-motion: reduce)").matches);
    return () => window.removeEventListener("hashchange", navigate);
  }, []);
  const context = view === "Studio" || view === "Runs";
  const project =
    floor.projects.find((p) => p.id === projectId && !p.archived) ??
    (selected?.id === projectId && !floor.projects.some((p) => p.id === projectId)
      ? selected
      : context
        ? undefined
        : floor.projects.find((p) => p.id === defaultProject));
  const members = project?.team.flatMap((id) => floor.workers.filter((w) => w.name === id)) ?? [];
  const projectRuns = floor.runs.filter((r) => r.projectId === project?.id);
  const current = floor.active.filter((t) => projectRuns.some((r) => r.id === t.runId));
  const draining = floor.workers.filter(
    (w) => !project?.team.includes(w.name) && current.some((t) => t.runner === w.name),
  );
  const scoped = {
    ...floor,
    workers: members,
    runs: projectRuns,
    active: current,
    activity: floor.activity.filter((a) => a.projectId === project?.id),
  };
  const inspector = (id: string) => setPanel({ type: "run", id });
  function choose(project: Project, open = true) {
    if (open) location.hash = "Studio/" + project.id;
    setSelected(project);
    setProjectId(project.id);
    localStorage.setItem("projectId", project.id);
    setPanel(undefined);
  }
  function show(run: Run) {
    setPanel({ type: "run", id: run.id });
  }
  function select(worker: Worker) {
    setPanel({ type: "worker", worker });
  }
  function create(
    runner: Runner = members.find(
      (w) => floor.online.includes(w.name) && !floor.active.some((t) => t.runner === w.name),
    )?.name ??
      members[0]?.name ??
      "Nova",
  ) {
    setPanel({ type: "create", runner });
  }
  function copy(run: RunDetail) {
    const source = floor.projects.find((p) => p.id === run.projectId);
    if (source) choose(source, false);
    setPanel({ type: "create", runner: run.runner, copy: run });
  }
  const office = view === "Studio";
  function openChat(target: Project) {
    if (!office || projectId !== target.id) choose(target);
    setTab("Team Lead");
    window.requestAnimationFrame(() => {
      const box = document.querySelector<HTMLTextAreaElement>(".studio-chat .write textarea");
      box?.focus({ preventScroll: true });
      box?.closest(".studio-chat")?.scrollIntoView({ block: "center" });
    });
  }

  const caps = onlineCaps(floor);
  const hq = view === "HQ";
  const reviews = (context ? scoped : floor).runs.filter((r) => r.status === "review");
  return (
    <>
      <header className="top">
        <div className="wrap">
          <button className="brand" onClick={() => (location.hash = "HQ")} aria-label="Workfloor home">
            <span className="mark">
              <b />
              <b />
              <b />
            </span>
            {office ? project?.name + " HQ" : "WORKFLOOR"}
          </button>
          <nav>
            {(Object.keys(views) as (keyof typeof views)[]).map((name) => {
              const Icon = views[name];
              return (
                <button
                  key={name}
                  title={name}
                  aria-label={name}
                  aria-current={(context ? "Projects" : view) === name ? "page" : undefined}
                  onClick={() => (location.hash = name)}
                >
                  <Icon size={17} />
                  <span>{name}</span>
                </button>
              );
            })}
          </nav>
          <span className="head-stat">
            {context ? members.length + 1 + " assigned · " : ""}
            {(context ? scoped : floor).active.length} working ·{" "}
            {meter(floor, context ? project?.id : undefined)}
          </span>
          <span className="connection" role="status">
            <i className={connection === "Connected" ? "online" : ""} />
            {connection}
          </span>
          {reviews.length > 0 && (
            <button
              className="flex items-center gap-1"
              aria-label="Pending approvals"
              onClick={() => show(reviews[0])}
            >
              <Bell size={18} />
              {reviews.length}
            </button>
          )}
          <Avatar index={project && office ? project.lead.avatar : floor.director?.avatar} size={32} />
        </div>
      </header>
      <main className="wrap">
        {view === "Workers" ? (
          <Library floor={floor} />
        ) : (
          <div className="heading">
            <div className="min-w-0">
              {context && (
                <button
                  aria-label={office ? "Back to projects" : "Back to studio"}
                  className="crumb"
                  onClick={() => (location.hash = office ? "Projects" : "Studio/" + projectId)}
                >
                  <ArrowLeft size={14} />
                  {office ? "Projects" : project?.name}
                </button>
              )}
              <h1 className="truncate" aria-label={office ? project?.name : undefined}>
                {office
                  ? project?.name + " HQ"
                  : hq
                    ? "Headquarters"
                    : view === "Runs"
                      ? "Run history"
                      : view}
              </h1>
              {hq && <small>Your projects, teams and overall activity.</small>}
              {office && project && <ProjectMeta project={project} floor={floor} />}
            </div>
            {view === "Projects" || hq ? (
              <Button disabled={!project} onClick={() => setPanel({ type: "project" })}>
                <Plus />
                New project
              </Button>
            ) : context ? (
              <div className="flex gap-2 flex-wrap">
                {office && project && (
                  <Button className={members.length ? "jump-chat" : ""} onClick={() => openChat(project)}>
                    Chat
                  </Button>
                )}
                {office && (
                  <Button variant="outline" onClick={() => (location.hash = "Runs/" + projectId)}>
                    Runs
                  </Button>
                )}
                {office && project && (
                  <Button variant="outline" onClick={() => setPanel({ type: "project", edit: project })}>
                    Project settings
                  </Button>
                )}
                {project && !!members.length && (
                  <Button variant="outline" onClick={() => create()}>
                    New run
                  </Button>
                )}
                {project && !office && !members.length && (
                  <Button onClick={() => openChat(project)}>Plan in chat</Button>
                )}
              </div>
            ) : view === "Settings" ? (
              <Button variant="outline" disabled={!project} onClick={() => project && choose(project)}>
                Open studio
              </Button>
            ) : (
              <div className="flex items-center gap-2 min-w-0">
                <select
                  className="focus-visible:outline-primary"
                  aria-label="Filter by project"
                  value={project?.id ?? ""}
                  onChange={(e) => {
                    const target = floor.projects.find((p) => p.id === e.target.value);
                    if (target) choose(target, false);
                  }}
                >
                  {floor.projects
                    .filter((p) => !p.archived)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
                <Button variant="outline" disabled={!project} onClick={() => project && choose(project)}>
                  Open studio
                </Button>
              </div>
            )}
          </div>
        )}
        {hq && floor.director && (
          <>
            <Metrics floor={floor} />
            <div className="hq-layout">
              <Overview floor={floor} open={choose} show={show} />
              <Chat
                key="director"
                message={drafts.director ?? ""}
                setMessage={(s) => updateDraft((prev) => ({ ...prev, director: s }))}
                runs={[]}
                capabilities={caps}
                show={inspector}
                profile={floor.director}
                edit={() => setPanel({ type: "coordinator", id: "director" })}
              />
            </div>
          </>
        )}
        {view === "Projects" && project && (
          <ProjectHome floor={floor} open={choose} edit={(edit) => setPanel({ type: "project", edit })} />
        )}
        {view === "Settings" && <SettingsPage animate={animate} setAnimate={setAnimate} />}
        {context && reviews.length > 0 && (
          <button className="review-bar" onClick={() => show(reviews[0])}>
            <MessageCircleQuestion size={18} />
            <b>{reviews.length} awaiting review</b>
            <span className="truncate">{reviews[0].title}</span>
            <strong>Review →</strong>
          </button>
        )}
        {office && project && (
          <div className="studio">
            <div className="studio-chat">
              <div className="desk-tabs">
                {["Team Lead", "Team", "Activity", "Tasks"].map((item) => (
                  <button key={item} aria-pressed={tab === item} onClick={() => setTab(item)}>
                    {item}
                  </button>
                ))}
              </div>
              <div hidden={tab !== "Team Lead"}>
                <Chat
                  message={drafts[project.id] ?? ""}
                  edit={() => setPanel({ type: "coordinator", id: project.id })}
                  profile={project.lead}
                  setMessage={(value) => updateDraft((prev) => ({ ...prev, [project.id]: value }))}
                  capabilities={caps}
                  key={project.id}
                  runs={scoped.runs}
                  project={project}
                  show={inspector}
                />
              </div>
              {tab === "Team" && (
                <>
                  <button
                    className="hq-row"
                    onClick={() => setPanel({ type: "coordinator", id: project.id })}
                  >
                    <Avatar index={project.lead.avatar} />
                    {project.lead.displayName} · Team Lead
                  </button>
                  <WorkerList floor={scoped} manage={() => setPanel({ type: "team" })} select={select} />
                </>
              )}
              {tab === "Activity" && (
                <section className="card">
                  {!scoped.activity.length && <p className="empty">No activity yet</p>}
                  {scoped.activity.map((a) => (
                    <button key={a.id} className="hq-row" onClick={() => inspector(a.runId)}>
                      <span />
                      <span>
                        <strong>
                          {a.worker} · {a.event}
                        </strong>
                        <small>
                          {a.label} · {new Date(a.createdAt).toLocaleString()}
                        </small>
                      </span>
                    </button>
                  ))}
                </section>
              )}
              {tab === "Tasks" && (
                <section className="card">
                  {!projectRuns.length && <p className="empty">No tasks yet</p>}
                  {projectRuns.map((r) => (
                    <button key={r.id} className="hq-row" onClick={() => show(r)}>
                      <span />
                      <span>
                        <strong>{r.title}</strong>
                        <small>
                          {r.completed}/{r.total} tasks · {r.status}
                        </small>
                      </span>
                    </button>
                  ))}
                </section>
              )}
            </div>
            <div className="studio-floor">
              <VirtualOffice
                project={project}
                editLead={() => setPanel({ type: "coordinator", id: project.id })}
                key={project.id}
                show={inspector}
                floor={{
                  ...scoped,
                  workers: [...members, ...draining].map((w) => ({
                    ...w,
                    ...current.find((task) => task.runner === w.name)?.identity,
                  })),
                }}
                select={select}
                animate={animate}
              />
              <Timeline key={project.id} floor={scoped} animate={animate} show={inspector} />
            </div>
            <div className="studio-runs">
              <RunList
                key={project.id}
                floor={floor}
                projectId={project.id}
                show={show}
                more={() => (location.hash = "Runs/" + project.id)}
                create={() => (members.length ? create() : openChat(project))}
              />
            </div>
          </div>
        )}
        {project ? (
          <div>
            {view === "Runs" && (
              <RunList
                key={project.id + view}
                floor={floor}
                projectId={project.id}
                show={show}
                create={() => (members.length ? create() : openChat(project))}
              />
            )}
            {view === "Usage" && (
              <p className="card p-4 mb-4">
                AI Director · {meter(floor, null)} · All offices · {meter(floor)}
              </p>
            )}
            {view === "Usage" && <UsageView floor={floor} projectId={project.id} />}
          </div>
        ) : (
          <p className="empty">
            {connection === "Connected"
              ? "Project unavailable. Open Projects to choose a workspace."
              : connection === "Reconnecting"
                ? "Waiting for the local API…"
                : "Connecting to the office…"}
          </p>
        )}
      </main>
      <Dialog
        open={!!panel}
        onOpenChange={(open) => {
          if (!open) setPanel(undefined);
        }}
      >
        <DialogContent
          className={
            panel?.type === "worker"
              ? "runner-detail"
              : panel?.type === "create" || panel?.type === "run"
                ? "wide-dialog"
                : ""
          }
        >
          {panel?.type === "coordinator" && floor.director && project && (
            <CoordinatorEditor
              id={panel.id}
              profile={panel.id === "director" ? floor.director : project.lead}
              caps={caps}
              close={() => setPanel(undefined)}
            />
          )}
          {panel?.type === "team" && project && (
            <Team project={project} floor={floor} close={() => setPanel(undefined)} />
          )}
          {panel?.type === "project" && project && (
            <Projects
              edit={panel.edit}
              floor={floor}
              choose={(target) => {
                choose(target, !panel.edit);
              }}
            />
          )}
          {panel?.type === "create" && project && (
            <Composer floor={scoped} project={project} runner={panel.runner} copy={panel.copy} show={show} />
          )}
          {panel?.type === "run" && (
            <Inspector
              key={panel.id}
              id={panel.id}
              floor={floor}
              rerun={copy}
              requestChanges={(run) => {
                const source = floor.projects.find((p) => p.id === run.projectId);
                if (!source) return;
                choose(source);
                setTab("Team Lead");
                updateDraft((prev) => ({
                  ...prev,
                  [source.id]: prev[source.id] || "Follow up on " + run.title + " (run " + run.id + "). ",
                }));
                window.setTimeout(
                  () => document.querySelector<HTMLTextAreaElement>(".write textarea")?.focus(),
                  150,
                );
              }}
            />
          )}
          {panel?.type === "worker" && (
            <WorkerPanel
              projectId={projectId}
              worker={floor.workers.find((w) => w.name === panel.worker.name) ?? panel.worker}
              floor={scoped}
              start={create}
              show={show}
              close={() => setPanel(undefined)}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
