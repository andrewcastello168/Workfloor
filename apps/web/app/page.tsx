"use client";

import { useEffect, useState } from "react";
import {
  ChartColumn,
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
import { Office, Avatar } from "@/components/office";
import { RunList, WorkerList, UsageView } from "@/components/lists";
import { WorkerPanel, Projects, Team } from "@/components/manage";
import { Composer, Inspector } from "@/components/runs";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useFloor } from "@/lib/live";

const views = { Projects: FolderKanban, Workers: Users, Usage: ChartColumn, Settings };
type View = keyof typeof views | "Studio" | "Runs";
type Panel =
  | { type: "create"; runner: Runner; copy?: RunDetail }
  | { type: "worker"; worker: Worker }
  | { type: "run"; id: string }
  | { type: "project"; edit?: Project }
  | { type: "team" };

export default function Home() {
  const { floor, connection } = useFloor();
  const [view, setView] = useState<View>("Projects");
  const [panel, setPanel] = useState<Panel>();
  const [projectId, setProjectId] = useState(defaultProject);
  const [selected, setSelected] = useState<Project>();
  const [drafts, updateDraft] = useState<Record<string, string>>({});
  const [animate, setAnimate] = useState(true);
  useEffect(() => {
    const navigate = () => {
      const [hash, id] = location.hash.slice(1).split("/");
      if (id) setProjectId(id);
      setView(
        Object.hasOwn(views, hash) || hash === "Studio" || hash === "Runs" ? (hash as View) : "Projects",
      );
      setPanel(undefined);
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

  const reviews = scoped.runs.filter((r) => r.status === "review");
  return (
    <>
      <header className="top">
        <div className="wrap">
          <button className="brand" onClick={() => (location.hash = "Projects")} aria-label="Workfloor home">
            <span className="mark">
              <b />
              <b />
              <b />
            </span>
            Workfloor
          </button>
          <nav>
            {(Object.keys(views) as (keyof typeof views)[]).map((name) => {
              const Icon = views[name];
              return (
                <button
                  key={name}
                  aria-current={(context ? "Projects" : view) === name ? "page" : undefined}
                  onClick={() => (location.hash = name)}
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
          <Avatar size={35} />
        </div>
      </header>
      <main className="wrap">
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
            <h1 className="truncate">{office ? project?.name : view === "Runs" ? "Run history" : view}</h1>
          </div>
          {view === "Projects" ? (
            <Button disabled={!project} onClick={() => setPanel({ type: "project" })}>
              <Plus />
              New project
            </Button>
          ) : context ? (
            <div className="flex gap-2">
              {office && (
                <Button variant="outline" onClick={() => (location.hash = "Runs/" + projectId)}>
                  Runs
                </Button>
              )}
              <Button variant="outline" disabled={!project} onClick={() => create()}>
                New run
              </Button>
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
              <Chat
                message={drafts[project.id] ?? ""}
                setMessage={(value) => updateDraft((prev) => ({ ...prev, [project.id]: value }))}
                capabilities={
                  floor.workers.find((w) => floor.online.includes(w.name))?.capabilities ?? {
                    cli: [],
                    api: [],
                    roots: [],
                  }
                }
                key={project.id}
                runs={scoped.runs}
                project={project}
                show={inspector}
              />
              <WorkerList
                floor={scoped}
                manage={() => setPanel({ type: "team" })}
                select={select}
                more={() => (location.hash = "Workers")}
              />
            </div>
            <div className="studio-floor">
              <Office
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
                create={() => create()}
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
                create={() => create()}
              />
            )}
            {view === "Workers" && (
              <WorkerList floor={scoped} manage={() => setPanel({ type: "team" })} select={select} />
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
          {panel?.type === "run" && <Inspector key={panel.id} id={panel.id} floor={floor} rerun={copy} />}
          {panel?.type === "worker" && (
            <WorkerPanel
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
