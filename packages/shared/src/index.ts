import { z } from "zod";

export const runners = ["Nova", "Atlas", "Pixel", "Sage"] as const;
export type Runner = string;
export const templates = {
  types: "Check TypeScript types",
  tests: "Run unit tests",
  todos: "Find TODO comments",
  overview: "Analyze project structure",
  dependencies: "List workspace dependencies",
  git: "Review Git changes",
} as const;
export const actions = { ...templates, prompt: "AI prompt" };
export const defaultProject = "00000000-0000-4000-8000-000000000001";
export const engines = {
  local: "Local checks",
  cli: "Codex CLI",
  api: "OpenAI API",
  claude: "Claude Code",
  anthropic: "Anthropic API",
  custom: "Custom API",
};
export type Engine = keyof typeof engines;
export const finished = ["completed", "cancelled", "failed"] as const;
export const statusLabels = {
  queued: "Queued",
  running: "Running",
  review: "Needs approval",
  paused: "Paused",
  completed: "Completed",
  cancelled: "Cancelled",
  failed: "Failed",
};
export type RunStatus = keyof typeof statusLabels;
export type Status = Exclude<RunStatus, "review" | "paused">;
export const isFinished = (status: RunStatus) => finished.some((s) => s === status);

// PostgreSQL text columns reject U+0000.
const text = z
  .string()
  .trim()
  .refine((value) => !value.includes("\0"));
const title = text.min(1).max(80);
export const runner = z.union([z.enum(runners), z.uuid()]);
export const providers = ["cli", "api", "claude", "anthropic", "custom"] as const;
export type Provider = (typeof providers)[number];
export const effortSchema = z.enum(["minimal", "low", "medium", "high", "xhigh", "max", "ultra"]);
export type Effort = z.infer<typeof effortSchema>;
export const model = z
  .string()
  .max(160)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*(?:[/:][a-zA-Z0-9][a-zA-Z0-9._-]*)*$/);
export const gatewayInfo = z.strictObject({
  name: text.min(1).max(40),
  base: z
    .string()
    .trim()
    .max(256)
    .regex(/^https:\/\/[a-zA-Z0-9.-]+(?:\/[a-zA-Z0-9_-][a-zA-Z0-9._~-]*)*\/?$/)
    .transform((v) => v.replace(/\/$/, "")),
});
export type GatewayInfo = z.infer<typeof gatewayInfo>;
export const workerInput = z
  .strictObject({
    displayName: text.min(1).max(18),
    role: text.min(1).max(48),
    avatar: z.number().int().min(0).max(4),
    instructions: text.max(1500),
    engine: z.enum(["local", ...providers]),
    effort: effortSchema.nullish(),
    permissions: z.strictObject({ checks: z.boolean(), edits: z.boolean() }).optional(),
    model: model.nullable(),
  })
  .refine((w) => (w.engine === "local") === (w.model === null) && (!w.effort || w.engine !== "local"));
export type WorkerInput = z.infer<typeof workerInput>;
export const teamChange = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("create"), profile: workerInput }),
  z.strictObject({ action: z.literal("add"), worker: runner }),
  z.strictObject({ action: z.literal("remove"), worker: runner }),
]);
export type TeamChange = z.infer<typeof teamChange>;
export interface Capabilities {
  coding?: boolean;
  managed?: boolean;
  publishing?: boolean;
  verification?: boolean;
  planner?: Planner;
  cli: string[];
  api: string[];
  claude?: string[];
  anthropic?: string[];
  custom?: string[];
  gateway?: GatewayInfo;
  efforts?: Record<string, Effort[]>;
  repositories?: string[];
  roots: string[];
}
export interface Worker extends Omit<WorkerInput, "instructions"> {
  name: Runner;
  capabilities: Capabilities;
}

export const projectInput = z.strictObject({
  name: text.min(1).max(42),
  description: text.max(250).default(""),
  workspace: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,32}$/)
    .default("default"),
});
export type Project = z.infer<typeof projectInput> & {
  id: string;
  archived: boolean;
  team: Runner[];
  lead: Coordinator;
  source: "github" | "empty" | "local";
  repository: string | null;
  branch: string | null;
  capacity: number;
};
export const taskInput = z.strictObject({
  kind: z.enum(Object.keys(templates) as (keyof typeof templates)[]),
  runner,
  title: title.optional(),
  projectId: z.uuid().optional(),
});
export type TaskInput = z.infer<typeof taskInput>;
export type Kind = TaskInput["kind"];
const editPath = z
  .string()
  .max(180)
  .regex(/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-][a-zA-Z0-9._-]*\.(?:tsx?|jsx?|css|md|html)$/);
export const editFiles = z
  .array(editPath)
  .max(4)
  .refine((paths) => new Set(paths).size === paths.length);
export const editResponse = z
  .strictObject({
    files: z
      .array(
        z.strictObject({
          path: editPath,
          content: z
            .string()
            .min(1)
            .max(24576)
            .refine((s) => !s.includes("\0")),
        }),
      )
      .min(1)
      .max(4),
  })
  .refine((r) => editFiles.safeParse(r.files.map((f) => f.path)).success);
const dependencies = z.array(z.number().int().positive()).max(32).optional();
function validGraph(steps: { dependsOn?: number[]; includePrevious: boolean }[]) {
  return steps.every(
    (s, i) =>
      !s.dependsOn ||
      (new Set(s.dependsOn).size === s.dependsOn.length &&
        s.dependsOn.every((n) => n <= i) &&
        (!s.includePrevious || s.dependsOn.includes(i))),
  );
}
export function prerequisites(s: { dependsOn?: number[] }, i: number) {
  return s.dependsOn ?? (i ? [i] : []);
}
const stepInput = z
  .strictObject({
    runner,
    kind: z.enum(Object.keys(actions) as (keyof typeof actions)[]),
    review: z.boolean().default(false),
    prompt: text.max(6000).default(""),
    includePrevious: z.boolean().default(false),
    dependsOn: dependencies,
    files: editFiles.optional(),
  })
  .refine((s) =>
    s.kind === "prompt" ? s.prompt.length > 0 : !s.files?.length && !s.prompt && !s.includePrevious,
  );
export const runInput = z
  .strictObject({ projectId: z.uuid(), title, steps: z.array(stepInput).min(1).max(32) })
  .refine((r) => !r.steps[0]?.includePrevious && validGraph(r.steps));
export type RunInput = z.infer<typeof runInput>;
export type StepInput = RunInput["steps"][number];
export const intervention = z.strictObject({
  action: z.enum(["approve", "reject", "pause", "resume", "cancel"]),
  step: z.number().int().min(1).max(32),
  version: z.number().int().positive().optional(),
  note: text.max(1000).default(""),
});
export type Intervention = z.infer<typeof intervention>;

export interface Task {
  identity?: Pick<WorkerInput, "displayName" | "role" | "avatar"> | null;
  id: string;
  runId: string;
  step: number;
  kind: keyof typeof actions;
  title: string;
  runner: Runner;
  status: Status;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  engine: Engine;
  model: string | null;
  review: boolean;
  approvedAt: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
}
export interface TaskDetail extends Task {
  publication?: string | null;
  effort?: Effort | null;
  retired: boolean;
  files: string[];
  checkpoint: { base: string; commit: string; folder: string } | null;
  dependsOn: number[];
  output: string;
  prompt: string;
  instructions: string;
  includePrevious: boolean;
  feedback: string;
}
export interface Run {
  outcome?: "accepted" | "discarded" | null;
  version: number;
  id: string;
  projectId: string;
  title: string;
  status: RunStatus;
  step: number;
  total: number;
  completed: number;
  pauseRequested: boolean;
  createdAt: string;
  updatedAt: string;
  workspace: string;
  runner: Runner;
  kind: Task["kind"];
}
export const verification = z.strictObject({
  id: z.uuid(),
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  kind: z.enum(["tests", "types"]),
  confirm: z.literal(true),
});
export interface RunDetail extends Run {
  verifications?: {
    id: number;
    taskId: string;
    commit: string;
    kind: string;
    output: string | null;
    status: "running" | "completed" | "failed";
    startedAt: string;
    image: string;
  }[];
  steps: TaskDetail[];
  events: { action: string; note: string; step: number; createdAt: string }[];
}
export interface Usage {
  runner: Runner;
  engine: Engine;
  model: string | null;
  attempts: number;
  completed: number;
  failed: number;
  milliseconds: number;
  inputTokens: number | null;
  outputTokens: number | null;
  metered: number;
}
export interface Floor {
  planning?: (string | null)[];
  totals?: MeterTotals[];
  director?: Coordinator;
  activity: {
    id: number;
    projectId: string;
    taskId: string;
    runId: string;
    worker: string;
    label: string;
    event: string;
    createdAt: string;
  }[];
  online: Runner[];
  capabilities?: Capabilities;
  active: Task[];
  recent: Task[];
  queued: number;
  workers: Worker[];
  projects: Project[];
  runs: Run[];
}

export const messageInput = z.strictObject({
  targetId: z.uuid().optional(),
  message: text.min(1).max(6000),
  after: z.number().int().nonnegative(),
  engine: z.enum(providers),
  model,
});
export type Message = z.infer<typeof messageInput>;
export type Planner = Pick<Message, "engine" | "model">;
export interface RevisionTarget {
  status?: RunStatus;
  id: string;
  version: number;
  title: string;
  tasks: Pick<
    TaskDetail,
    | "step"
    | "runner"
    | "kind"
    | "status"
    | "dependsOn"
    | "prompt"
    | "engine"
    | "model"
    | "files"
    | "retired"
    | "review"
    | "includePrevious"
  >[];
  team: Pick<Worker, "name" | "displayName" | "role" | "engine" | "model">[];
}
export type Turn = Planner & {
  target: RevisionTarget | null;
  revision: Revision | null;
  proposal: Proposal | null;
  decision: Decision["decision"] | null;
  runId: string | null;
  id: number;
  projectId: string | null;
  message: string;
  reply: string;
  status: "queued" | "planning" | "answered" | "failed";
  inputTokens: number | null;
  outputTokens: number | null;
};
export interface Conversation {
  coordinator?: Coordinator;
  turns: Turn[];
  planner?: Planner;
  usage: { input: string | null; output: string | null; reported: string };
}

const plannedStep = z.strictObject({
  worker: text.min(1).max(18),
  kind: z.enum(Object.keys(actions) as (keyof typeof actions)[]),
  prompt: text.max(6000).default(""),
  includePrevious: z.boolean().default(false),
  dependsOn: dependencies,
  files: editFiles.optional(),
  review: z.boolean().default(false),
});
export const proposalSchema = z
  .strictObject({
    title,
    objective: text.min(1).max(1000).optional(),
    warnings: z.array(text.min(1).max(400)).max(6).optional(),
    team: z.array(workerInput).min(1).max(32),
    steps: z.array(plannedStep).min(1).max(32),
  })
  .refine((p) => {
    const names = p.team.map((w) => w.displayName.toLowerCase());
    return (
      validGraph(p.steps) &&
      new Set(names).size === names.length &&
      p.steps.every((s, i) => {
        const w = p.team.find((w) => w.displayName === s.worker);
        return (
          w &&
          (s.kind === "prompt"
            ? w.engine !== "local" && !!s.prompt && (i > 0 || !s.includePrevious)
            : !s.files?.length && !s.prompt && !s.includePrevious)
        );
      })
    );
  });
export type Proposal = z.infer<typeof proposalSchema>;
export const revisionSchema = z
  .strictObject({
    team: z.array(workerInput).max(32),
    remove: z.array(text.min(1).max(18)).max(32),
    changes: z
      .array(
        z.strictObject({
          step: z.number().int().min(1).max(32),
          task: plannedStep.extend({ dependsOn: z.array(z.number().int().positive()).max(32) }).nullable(),
        }),
      )
      .max(16),
    impact: text.min(1).max(1500),
    rework: text.min(1).max(1200),
  })
  .refine((r) => {
    if (!r.changes.length && !r.remove.length && !r.team.length) return false;
    const names = r.team.map((w) => w.displayName.toLowerCase());
    if (
      new Set(names).size !== names.length ||
      new Set(r.changes.map((c) => c.step)).size !== r.changes.length ||
      r.remove.some((n) => names.includes(n.toLowerCase()))
    )
      return false;
    return r.changes.every(({ step, task }) => {
      if (!task) return true;
      const w = r.team.find((w) => w.displayName === task.worker);
      return (
        w &&
        new Set(task.dependsOn).size === task.dependsOn.length &&
        task.dependsOn.every((n) => n < step) &&
        (task.kind === "prompt"
          ? w.engine !== "local" &&
            !!task.prompt &&
            (!task.includePrevious || task.dependsOn.includes(step - 1))
          : !task.prompt && !task.includePrevious && !task.files?.length)
      );
    });
  });
export type Revision = z.infer<typeof revisionSchema>;
export const plannerResponse = z.strictObject({
  reply: text.min(1).max(4000),
  proposal: proposalSchema.nullable(),
  revision: revisionSchema.nullish(),
  targetId: z.uuid().nullish(),
});
export const decisionInput = z.strictObject({
  id: z.number().int().positive(),
  decision: z.enum(["approve", "dismiss"]),
});
export type Decision = z.infer<typeof decisionInput>;
export function permission(kind: keyof typeof actions, engine: Engine) {
  if (kind === "prompt")
    return engine === "cli"
      ? "Read workspace and send context via Codex"
      : "Send prompt to " + engines[engine];
  return kind === "tests" || kind === "types" ? "Execute repository checks" : "Read workspace";
}

export type Connection = {
  status: "missing" | "signed-out" | "unavailable" | "ready" | "unconfigured";
  catalog: string[];
  source?: "environment" | "session" | "cli";
  restricted?: boolean;
};
export type Setup = {
  connections: Record<Provider, Connection>;
  capabilities: Capabilities;
};
const sessionKey = z
  .string()
  .trim()
  .min(8)
  .max(1024)
  .regex(/^[!-~]+$/);
export const setupInput = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("refresh") }),
  z.strictObject({
    action: z.literal("connect"),
    engine: z.enum(["api", "anthropic"]),
    key: sessionKey,
  }),
  z.strictObject({ action: z.literal("gateway"), gateway: gatewayInfo, key: sessionKey }),
  z.strictObject({ action: z.literal("forget"), engine: z.enum(["api", "anthropic", "custom"]) }),
  z.strictObject({ action: z.enum(["enable", "disable"]), engine: z.enum(providers), model }),
  z.strictObject({
    action: z.literal("planner"),
    planner: z.strictObject({ engine: z.enum(providers), model }).nullable(),
  }),
]);
export type SetupInput = z.infer<typeof setupInput>;
export const refineInput = z.strictObject({
  id: z.number().int().positive(),
  after: z.number().int().positive(),
  worker: text.min(1).max(18),
  profile: workerInput,
});
export type Refinement = z.infer<typeof refineInput>;

export function available(c: Capabilities, w: Pick<WorkerInput, "engine" | "model" | "effort">) {
  if (w.engine === "local") return !w.effort && !w.model;
  return (
    !!w.model &&
    !!c[w.engine]?.includes(w.model) &&
    (!w.effort || !!c.efforts?.[w.engine + "/" + w.model]?.includes(w.effort))
  );
}
export function allowed(w: WorkerInput, s: Pick<StepInput, "kind" | "files">) {
  if (s.files?.length && !w.permissions?.edits) return false;
  return !["tests", "types"].includes(s.kind) || w.permissions?.checks !== false;
}
export function validateTeam(plan: Proposal | Revision, c: Capabilities) {
  for (const worker of plan.team)
    if (!available(c, worker))
      return "Unavailable model or reasoning setting for " + worker.displayName + ".";
  const steps = "steps" in plan ? plan.steps : plan.changes.map((change) => change.task);
  for (const step of steps) {
    if (!step) continue;
    const worker = plan.team.find((w) => w.displayName === step.worker);
    if (!worker || !allowed(worker, step)) return "Check worker permissions for " + step.worker + ".";
    if (step.files?.length && !c.coding) return "Checkpoint editing is disabled.";
  }
}

export const coordinatorInput = z.strictObject({
  displayName: text.min(1).max(18),
  avatar: z.number().int().min(0).max(4),
  planner: z.strictObject({ engine: z.enum(providers), model }).nullable(),
  instructions: text.max(1500),
});
export type Coordinator = z.infer<typeof coordinatorInput>;
export type Template = { id: string; profile: WorkerInput };
export const repositoryName = z
  .string()
  .max(140)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}\/[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,99}$/)
  .refine((v) => !v.toLowerCase().endsWith(".git") && !v.includes("..") && !v.endsWith("."));
export const sourceInput = z.discriminatedUnion("source", [
  projectInput.extend({ source: z.literal("local").default("local") }),
  projectInput.omit({ workspace: true }).extend({ source: z.literal("empty") }),
  projectInput.omit({ workspace: true }).extend({ source: z.literal("github"), repository: repositoryName }),
]);
export const publication = z.strictObject({
  id: z.uuid(),
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  repository: repositoryName,
  confirm: z.literal(true),
});
export const deliveryDecision = z.strictObject({
  decision: z.enum(["accepted", "discarded"]),
  version: z.number().int().positive(),
});
export type Publication = z.infer<typeof publication>;
export type MeterTotals = {
  projectId: string | null;
  tokens: string | null;
  requests: string;
  reported: string;
};
