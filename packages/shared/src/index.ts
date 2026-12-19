import { z } from "zod";

export const runners = ["Nova", "Atlas", "Pixel", "Sage"] as const;
export type Runner = (typeof runners)[number];

export const templates = {
  types: "Check TypeScript types",
  tests: "Run unit tests",
  todos: "Find TODO comments",
  overview: "Analyze project structure",
  dependencies: "List workspace dependencies",
  git: "Review Git changes",
} as const;

export const taskInput = z
  .object({
    kind: z.enum(Object.keys(templates) as [keyof typeof templates, ...(keyof typeof templates)[]]),
    runner: z.enum(runners),
    title: z.string().trim().min(1).max(80).optional(),
  })
  .strict();

export type TaskInput = z.infer<typeof taskInput>;
export type Kind = TaskInput["kind"];
export type Status = "queued" | "running" | "completed" | "failed" | "cancelled";

export interface Task {
  id: string;
  kind: Kind;
  title: string;
  runner: Runner;
  status: Status;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface TaskDetail extends Task {
  output: string;
}

export interface Floor {
  online: Runner[];
  active: Task[];
  recent: Task[];
  queued: number;
}
