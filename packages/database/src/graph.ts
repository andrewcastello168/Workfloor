import type { Knex } from "knex";
import type { TaskDetail, Run } from "@workfloor/shared";

// Call with the run locked. Edges point only to earlier steps, so one pass
// propagates failures through descendants without touching independent work.
export async function reconcile(tx: Knex, run: Run, pause = run.pauseRequested) {
  const steps: TaskDetail[] = await tx("tasks").where({ runId: run.id, retired: false }).orderBy("step");
  const done = new Set<number>(),
    blocked = new Set<number>();
  const ready: TaskDetail[] = [],
    active: TaskDetail[] = [];
  for (const task of steps) {
    if (task.status === "queued" && task.dependsOn.some((n) => blocked.has(n))) {
      await tx("tasks").where({ id: task.id }).update({ status: "cancelled", finishedAt: tx.fn.now() });
      task.status = "cancelled";
    }
    if (task.status === "completed") done.add(task.step);
    else if (task.status === "running") active.push(task);
    else if (task.status === "queued") {
      if (task.dependsOn.every((n) => done.has(n))) ready.push(task);
    } else blocked.add(task.step);
  }
  const gate = ready.find((t) => t.review && !t.approvedAt);
  const failed = steps.find((t) => t.status === "failed");
  const current = gate ?? active[0] ?? ready[0] ?? failed ?? steps.at(-1)!;
  const status =
    active.length === 0 && !ready.length
      ? failed
        ? "failed"
        : blocked.size
          ? "cancelled"
          : "completed"
      : pause
        ? active.length
          ? "running"
          : "paused"
        : gate
          ? "review"
          : active.length
            ? "running"
            : "queued";
  await tx("runs")
    .where({ id: run.id })
    .update({
      status,
      completed: done.size,
      step: current.step,
      pauseRequested: pause && status === "running",
      updatedAt: tx.raw("clock_timestamp()"),
    });
}
