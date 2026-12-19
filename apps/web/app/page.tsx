"use client";

import { useEffect, useState } from "react";
import {
  ChartColumn,
  Check,
  ChevronDown,
  FolderKanban,
  LayoutGrid,
  ListTodo,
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
import { Timeline } from "@/components/activity";
import { Chat } from "@/components/chat";
import { Office, Avatar } from "@/components/office";
import { RunList, WorkerList, UsageView } from "@/components/lists";
import { WorkerPanel, Projects, Team } from "@/components/manage";
import { Composer, Inspector } from "@/components/runs";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogClose } from "@/components/ui/dialog";
import { useFloor } from "@/lib/live";

const views = { Office: LayoutGrid, Runs: ListTodo, Workers: Users, Usage: ChartColumn };
type View = keyof typeof views;
type Panel =
  | { type: "create"; runner: Runner; copy?: RunDetail }
  | { type: "worker"; worker: Worker }
  | { type: "run"; id: string }
  | { type: "settings" | "projects" | "team" };

export default function Home() {
  const { floor, connection } = useFloor();
  const [view, setView] = useState<View>("Office");
  const [panel, setPanel] = useState<Panel>();
  const [projectId, setProjectId] = useState(defaultProject);
  const [selected, setSelected] = useState<Project>();
  const [animate, setAnimate] = useState(true);
  useEffect(() => {
    const navigate = () => {
      const hash = location.hash.slice(1);
      setView(Object.hasOwn(views, hash) ? (hash as View) : "Office");
      setPanel(undefined);
    };
    navigate();
    window.addEventListener("hashchange", navigate);
    setProjectId(localStorage.getItem("projectId") ?? defaultProject);
    const saved = localStorage.getItem("animate");
    setAnimate(saved ? saved === "true" : !matchMedia("(prefers-reduced-motion: reduce)").matches);
    return () => window.removeEventListener("hashchange", navigate);
  }, []);
  const project =
    floor.projects.find((p) => p.id === projectId && !p.archived) ??
    (selected?.id === projectId && !floor.projects.some((p) => p.id === projectId)
      ? selected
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
  function choose(project: Project) {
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
    if (source) choose(source);
    setPanel({ type: "create", runner: run.runner, copy: run });
  }
  const office = view === "Office";
  const reviews = scoped.runs.filter((r) => r.status === "review");
  return (
    <>
      <header className="top">
        <div className="wrap">
          <button className="brand" onClick={() => (location.hash = "Office")} aria-label="Workfloor home">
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
          <h1>{office ? "Office floor" : view}</h1>
          <div className="flex items-center gap-2.5">
            <Button
              variant="outline"
              className="project"
              disabled={!project}
              onClick={() => setPanel({ type: "projects" })}
              aria-label="Projects"
            >
              <FolderKanban />
              <span className="truncate">{project?.name ?? "Projects"}</span>
              <ChevronDown />
            </Button>
            <Button variant="outline" disabled={!project} onClick={() => create()}>
              <Plus strokeWidth={2.4} />
              New run
            </Button>
          </div>
        </div>
        {reviews.length > 0 && (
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
              <Chat key={project.id} runs={scoped.runs} project={project} show={inspector} />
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
                floor={{ ...scoped, workers: [...members, ...draining] }}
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
                more={() => (location.hash = "Runs")}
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
            {connection === "Reconnecting" ? "Waiting for the local API…" : "Connecting to the office…"}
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
          {panel?.type === "projects" && project && (
            <Projects current={project} floor={floor} choose={choose} />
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
          {panel?.type === "settings" && (
            <>
              <DialogTitle>Workspace settings</DialogTitle>
              <DialogDescription>
                {connection} · {floor.online.length} of 4 workers online · {floor.queued} queued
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
