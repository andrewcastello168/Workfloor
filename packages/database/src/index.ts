import { existsSync } from "node:fs";
import path from "node:path";
import knex, { type Knex } from "knex";
import { templates, type TaskInput, type Runner, type Task } from "@workfloor/shared";

export const repoRoot = path.resolve(__dirname, "../../..");
const envPath = path.join(repoRoot, ".env");
if (existsSync(envPath)) process.loadEnvFile(envPath);

export function connect(
  connection = process.env.DATABASE_URL ?? "postgres://workfloor:workfloor@127.0.0.1:5432/workfloor",
  searchPath?: string[],
) {
  return knex({
    client: "pg",
    connection,
    searchPath,
    pool: { min: 0, max: 8 },
    migrations: { directory: path.join(__dirname, "migrations"), loadExtensions: [".js"] },
  });
}

type StoredTask = Omit<Task, "createdAt" | "startedAt" | "finishedAt"> & {
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
};
const fields: (keyof StoredTask)[] = [
  "id",
  "kind",
  "title",
  "runner",
  "status",
  "createdAt",
  "startedAt",
  "finishedAt",
];
const latest = [
  { column: "createdAt", order: "desc" },
  { column: "id", order: "desc" },
];
const expired = "now() - interval '15 seconds'";

export async function enqueue(db: Knex, input: TaskInput): Promise<StoredTask> {
  const [task] = await db("tasks")
    .insert({
      kind: input.kind,
      runner: input.runner,
      title: input.title ?? templates[input.kind],
    })
    .returning(fields);
  return task;
}

export async function snapshot(db: Knex) {
  return db.transaction(
    async (tx) => {
      const online = await tx("runners")
        .whereRaw("heartbeat > " + expired)
        .orderBy("name")
        .pluck("name");
      const active = await tx("tasks").select(fields).where("status", "running").orderBy("runner");
      const recent = await tx("tasks").select(fields).orderBy(latest).limit(100);
      const [{ count }] = await tx("tasks").where("status", "queued").count();
      return { online, active, recent, queued: Number(count) };
    },
    { isolationLevel: "repeatable read", readOnly: true },
  );
}

// A single lease covers one named workstation. Row locks serialize competing
// processes, including a previous owner trying to write a late result.
export async function claim(db: Knex, runner: Runner, owner: string): Promise<StoredTask | undefined> {
  return db.transaction(async (tx) => {
    const slot = await tx("runners")
      .where({ name: runner })
      .forUpdate()
      .where((q) =>
        q
          .whereNull("owner")
          .orWhere("owner", owner)
          .orWhereRaw("heartbeat <= " + expired),
      )
      .first();
    if (!slot) return;
    await tx("runners").where({ name: runner }).update({ owner, heartbeat: tx.fn.now() });
    if (slot.owner !== owner) {
      await tx("tasks").where({ runner, status: "running" }).update({ status: "queued", startedAt: null });
    }
    const task = await tx("tasks")
      .where({ runner, status: "queued" })
      .orderBy("createdAt")
      .orderBy("id")
      .forUpdate()
      .first();
    if (!task) return;
    const [claimed] = await tx("tasks")
      .where("id", task.id)
      .update({ status: "running", startedAt: tx.fn.now() })
      .returning(fields);
    return claimed;
  });
}

export async function finish(
  db: Knex,
  runner: Runner,
  owner: string,
  id: string,
  result: { status: "completed" | "failed"; output: string },
) {
  return db.transaction(async (tx) => {
    const slot = await tx("runners").where({ name: runner, owner }).forUpdate().first();
    if (!slot) return 0;
    return tx("tasks")
      .where({ id, runner, status: "running" })
      .update({ ...result, finishedAt: tx.fn.now() });
  });
}

export async function release(db: Knex, owner: string) {
  await db("runners").where({ owner }).update({ owner: null, heartbeat: null });
}
