import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Archive,
  ArchiveRestore,
  Pencil,
  FolderGit2,
  Folder,
  Sparkles,
  ArrowRight,
  Monitor,
} from "lucide-react";
import { defaultProject, isFinished, engines, type Floor, type Project } from "@workfloor/shared";
import { person } from "@/lib/art/people";
import { layouts } from "@/lib/art/layouts";
import { cat, display } from "@/lib/art/room";
import { useAction } from "@/lib/query";
import { api } from "@/lib/live";
import { Button } from "./ui/button";

function Cover({ avatars, night }: { avatars: string; night: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current!.getContext("2d")!;
    const { width, height, background, spots, petX, petY } =
      layouts[localStorage.getItem("officeLayout") === "Classic" ? "Classic" : "Loft"];
    ctx.canvas.width = width;
    ctx.canvas.height = height;
    ctx.drawImage(background(night), 0, 0);
    for (const [i, v] of Array.from(avatars).entries()) {
      const { x, y, left } = spots[i];
      ctx.drawImage(person(Number(v)), x - 16, y);
      ctx.drawImage(display(false, 0), x + (left ? -30 : 30) - 14, y + 17);
    }
    ctx.drawImage(cat(false), petX, petY);
  }, [avatars, night]);
  return <canvas width={480} height={344} aria-hidden ref={canvas} className="cover" />;
}
export function ProjectHome({
  floor,
  open,
  edit,
}: {
  floor: Floor;
  open: (p: Project) => void;
  edit: (p: Project) => void;
}) {
  const { busy, submit, error } = useAction();
  const [archived, toggle] = useState(false);
  const all = floor.projects.filter((p) => p.archived === archived);
  const caps = floor.workers.find((w) => floor.online.includes(w.name))?.capabilities;
  const planner = caps?.planner;
  return (
    <div className="library">
      <div>
        <div className="library-bar">
          <button aria-pressed={!archived} onClick={() => toggle(false)}>
            My projects · {floor.projects.filter((p) => !p.archived).length}
          </button>
          <button aria-pressed={archived} onClick={() => toggle(true)}>
            Archived
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="shelves">
          {all.map((p, i) => {
            const active = floor.runs.filter((r) => r.projectId === p.id && !isFinished(r.status));
            const awaiting = active.filter((r) => r.status === "review").length;
            const Root = caps?.repositories?.includes(p.workspace) ? FolderGit2 : Folder;
            return (
              <article className="card book" key={p.id}>
                <button
                  className="book-open"
                  disabled={archived}
                  onClick={() => open(p)}
                  aria-label={"Open " + p.name}
                >
                  <Cover
                    avatars={p.team
                      .slice(0, 4)
                      .map((id) => floor.workers.find((w) => w.name === id)?.avatar ?? 0)
                      .join("")}
                    night={!!(i % 2)}
                  />
                  <span className="flex items-center justify-between px-5 mt-4 gap-3">
                    <strong className="truncate text-lg">{p.name}</strong>
                    {!archived && <ArrowUpRight size={19} />}
                  </span>
                  <span className="block px-5 text-muted-foreground truncate text-sm">
                    {p.description || p.team.length + " workers"}
                  </span>
                </button>
                <div className="book-foot">
                  <Root size={16} />
                  <span className="truncate">{p.workspace}</span>
                  <span className="ml-auto whitespace-nowrap">
                    {awaiting
                      ? awaiting + " awaiting review"
                      : active.length
                        ? active.length + " active"
                        : "Idle"}
                  </span>
                  {!archived && (
                    <Button variant="ghost" size="icon" aria-label={"Edit " + p.name} onClick={() => edit(p)}>
                      <Pencil />
                    </Button>
                  )}
                  {p.id !== defaultProject && (
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={busy}
                      aria-label={(archived ? "Restore " : "Archive ") + p.name}
                      onClick={() =>
                        submit(async () => {
                          await api("projects/" + p.id, { archived: !archived }, "PATCH");
                        })
                      }
                    >
                      {archived ? <ArchiveRestore /> : <Archive />}
                    </Button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
        {!all.length && <p className="card empty">No archived projects.</p>}
      </div>
      <aside className="library-side">
        <div className="card p-6">
          <span className="planner-icon">
            <Sparkles size={21} />
          </span>
          <h2 className="mt-4">{planner ? "Your AI planner" : "Connect a planner"}</h2>
          <p className="my-3 text-muted-foreground">
            {planner
              ? engines[planner.engine] + " · " + planner.model
              : "Use a signed-in CLI or an API key to plan work in chat. Local checks are available without an AI provider."}
          </p>
          <Button variant="outline" onClick={() => (location.hash = "Settings")}>
            {planner ? "Manage connections" : "Set up planner"} <ArrowRight />
          </Button>
        </div>
        <div className="card p-5">
          <div className="flex gap-2 items-center font-semibold">
            <Monitor size={17} /> Local runner <i className={caps ? "online ml-auto" : "ml-auto"} />
          </div>
          <p className="mt-2 text-muted-foreground text-sm">
            {caps
              ? caps.roots.length +
                " workspace" +
                (caps.roots.length === 1 ? "" : "s") +
                " · " +
                floor.online.length +
                " workers online"
              : "Waiting for a runner heartbeat"}
          </p>
        </div>
      </aside>
    </div>
  );
}
