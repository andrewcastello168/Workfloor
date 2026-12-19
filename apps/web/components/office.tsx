"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize, Minimize, Minus, Plus, Moon, Sun } from "lucide-react";
import { type Floor, type Worker } from "@workfloor/shared";
import { person, spots } from "@/lib/art/people";
import type { Activity } from "@/lib/art/scene";

export function Avatar({ index = 4, size = 32 }: { index?: number; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    ctx?.clearRect(0, 0, 40, 40);
    ctx?.drawImage(person(index), 4, 5);
  }, [index]);
  return (
    <canvas
      aria-hidden
      ref={ref}
      className="avatar"
      style={{
        width: size,
        height: size,
        backgroundColor: ["#e7ddff", "#d9ecfe", "#ffe1e9", "#d4f4e4", "#ede8ff"][index],
      }}
      width="40"
      height="40"
    />
  );
}

export function Office({
  floor,
  animate,
  select,
}: {
  floor: Floor;
  animate: boolean;
  select: (worker: Worker) => void;
}) {
  const [area, changeArea] = useState(0);
  const areas = Math.max(1, Math.ceil(floor.workers.length / 4));
  const room = Math.min(area, areas - 1);
  const desks = floor.workers.slice(room * 4, room * 4 + 4);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [night, setNight] = useState(false);
  const activity = useRef<Activity>({
    running: [],
    animate,
    night,
    ids: [],
    avatars: [],
    online: [],
    review: [],
  });
  useEffect(() => {
    setNight(localStorage.getItem("officeNight") === "true");
  }, []);
  const viewport = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(100);
  const [expanded, setExpanded] = useState(false);
  const drag = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    activity.current = {
      running: floor.active.map((task) => task.runner),
      animate,
      night,
      ids: desks.map((w) => w.name),
      avatars: desks.map((w) => w.avatar),
      online: floor.online,
      review: floor.runs.filter((r) => r.status === "review").map((r) => r.runner),
    };
  }, [floor, desks, animate, night]);
  useEffect(() => {
    let disposed = false;
    let destroy: (() => void) | undefined;
    void import("@/lib/art/scene").then(async ({ drawOffice }) => {
      if (disposed || !canvas.current) return;
      const cleanup = await drawOffice(canvas.current, () => activity.current);
      if (disposed) cleanup();
      else destroy = cleanup;
    });
    return () => {
      disposed = true;
      destroy?.();
    };
  }, []);
  useEffect(() => {
    const el = viewport.current!;
    el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
    el.scrollTop = (el.scrollHeight - el.clientHeight) / 2;
  }, [zoom, expanded, room]);
  useEffect(() => {
    function close(e: KeyboardEvent) {
      if (e.key === "Escape" && !document.querySelector('[role="dialog"]')) setExpanded(false);
    }
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, []);
  return (
    <div className={"office" + (expanded ? " expanded" : "")}>
      <div
        ref={viewport}
        className={zoom > 100 ? "viewport draggable" : "viewport"}
        tabIndex={0}
        role="region"
        aria-label="Office map. Use arrow keys to pan."
        onPointerDown={(e) => {
          if (e.pointerType === "touch" || e.target !== canvas.current) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = {
            x: e.clientX + e.currentTarget.scrollLeft,
            y: e.clientY + e.currentTarget.scrollTop,
          };
        }}
        onPointerMove={(e) => {
          if (drag.current) e.currentTarget.scrollTo(drag.current.x - e.clientX, drag.current.y - e.clientY);
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
      >
        <div className="scene" style={{ width: zoom + "%", minWidth: 8.5 * zoom }}>
          <canvas ref={canvas} width={640} height={196} aria-label="Live pixel office" />
          {desks.map((worker, i) => {
            const name = worker.name;
            const active = floor.active.find((task) => task.runner === name);
            const review = floor.runs.some((r) => r.runner === name && r.status === "review");
            const { x, y } = spots[i];
            return (
              <button
                className={"nametag" + (review ? " waiting" : active ? " busy" : "")}
                title={
                  worker.displayName + " · " + (review ? "Awaiting review" : (active?.title ?? worker.role))
                }
                key={name}
                onClick={() => select(worker)}
                style={{ left: x / 6.4 + "%", top: (y - 5) / 1.96 + "%" }}
              >
                <i
                  className={
                    review ? "attention" : floor.online.includes(name) ? (active ? "working" : "online") : ""
                  }
                />
                <span className="truncate">{worker.displayName}</span>
              </button>
            );
          })}
        </div>
      </div>
      {areas > 1 && (
        <div className="rooms">
          <button aria-label="Previous room" disabled={!room} onClick={() => changeArea(room - 1)}>
            <ChevronLeft />
          </button>
          <strong>
            Room {room + 1} / {areas}
          </strong>
          <button aria-label="Next room" disabled={room === areas - 1} onClick={() => changeArea(room + 1)}>
            <ChevronRight />
          </button>
        </div>
      )}
      <div className="zoom">
        <button disabled={zoom === 100} aria-label="Zoom out" onClick={() => setZoom(zoom - 25)}>
          <Minus />
        </button>
        <button aria-label="Reset zoom" onClick={() => setZoom(100)}>
          {zoom}%
        </button>
        <button disabled={zoom === 200} aria-label="Zoom in" onClick={() => setZoom(zoom + 25)}>
          <Plus />
        </button>
      </div>
      <button
        className="expand lighting"
        aria-label={night ? "Switch to day" : "Switch to night"}
        onClick={() => {
          setNight(!night);
          localStorage.setItem("officeNight", String(!night));
        }}
      >
        {night ? <Sun /> : <Moon />}
      </button>
      <button
        className="expand"
        aria-label={expanded ? "Exit expanded view" : "Expand office"}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? <Minimize /> : <Maximize />}
      </button>
    </div>
  );
}
