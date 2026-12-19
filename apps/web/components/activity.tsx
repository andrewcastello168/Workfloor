import { useState } from "react";
import { Activity, ChevronDown, CheckCircle2, AlertCircle, ArrowRight } from "lucide-react";
import type { Floor } from "@workfloor/shared";

export function Timeline({
  floor,
  show,
  animate,
}: {
  floor: Floor;
  show: (id: string) => void;
  animate: boolean;
}) {
  const [open, setOpen] = useState(false);
  const latest = floor.activity[0];
  if (!latest) return null;
  const Icon =
    latest.event === "completed" ? CheckCircle2 : latest.event === "failed" ? AlertCircle : Activity;
  return (
    <section className="activity card">
      <button
        className="flex w-full items-center gap-2 text-left"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon size={17} className={latest.event === "completed" ? "text-emerald-600" : "text-primary"} />
        <span className={animate ? "activity-summary truncate" : "truncate"} key={latest.id}>
          <strong>{latest.worker}</strong> · {latest.label} · {latest.event}
        </span>
        <span className="ml-auto text-xs font-semibold">Activity</span>
        <ChevronDown size={14} />
      </button>
      {open && (
        <div className="mt-3 max-h-48 overflow-auto">
          {floor.activity.slice(0, 24).map((a) => (
            <button
              className="flex w-full items-center gap-3 border-t py-2 text-left hover:bg-muted"
              key={a.id}
              onClick={() => show(a.runId)}
            >
              <time className="text-xs text-muted-foreground">
                {new Date(a.createdAt).toLocaleTimeString()}
              </time>
              <span className="truncate flex-1">
                {a.worker} · {a.label}
              </span>
              <strong>{a.event}</strong>
              <ArrowRight size={14} />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
