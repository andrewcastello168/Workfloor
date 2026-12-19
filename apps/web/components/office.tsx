"use client";

import { useEffect, useRef, useState } from "react";
import { Maximize, Minimize, Minus, Plus } from "lucide-react";
import { runners, type Floor, type Runner } from "@workfloor/shared";
import { person, spots } from "@/lib/art/people";
import type { Activity } from "@/lib/art/scene";

export function Avatar({ name, size = 32 }: { name?: Runner; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const index = name ? runners.indexOf(name) : 4;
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
  select: (runner: Runner) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const activity = useRef<Activity>({ running: [], animate });
  const viewport = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(100);
  const [expanded, setExpanded] = useState(false);
  const drag = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    activity.current = { running: floor.active.map((task) => task.runner), animate };
  }, [floor, animate]);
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
  }, [zoom, expanded]);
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
          {runners.map((name, i) => {
            const active = floor.active.some((task) => task.runner === name);
            const { x, y } = spots[i];
            return (
              <button
                className="nametag"
                key={name}
                onClick={() => select(name)}
                style={{ left: x / 6.4 + "%", top: (y - 5) / 1.96 + "%" }}
              >
                <i className={floor.online.includes(name) ? (active ? "working" : "online") : ""} />
                {name}
              </button>
            );
          })}
        </div>
      </div>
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
        className="expand"
        aria-label={expanded ? "Exit expanded view" : "Expand office"}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? <Minimize /> : <Maximize />}
      </button>
    </div>
  );
}
