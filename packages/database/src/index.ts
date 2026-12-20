import { existsSync } from "node:fs";
import path from "node:path";
import knex, { type Knex } from "knex";
import { finished } from "@workfloor/shared";
import { listRuns } from "./workflows";
import { totals, coordinator } from "./chat";
import { expired, liveCapabilities } from "./queue";
export * from "./workflows";
export * from "./queue";
export * from "./teams";
export * from "./chat";
export * from "./proposals";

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

const fields = [
  "id",
  "runId",
  "step",
  "runner",
  "identity",
  "title",
  "kind",
  "engine",
  "model",
  "status",
  "createdAt",
  "startedAt",
  "finishedAt",
  "review",
  "approvedAt",
  "inputTokens",
  "outputTokens",
];

export async function snapshot(db: Knex) {
  return db.transaction(
    async (tx) => {
      const workers = await tx("runners")
        .orderBy("name")
        .select(
          "name",
          "displayName",
          "avatar",
          "role",
          "engine",
          "model",
          "permissions",
          "effort",
          "capabilities",
        );
      const projects = await tx("projects").orderBy("createdAt");
      const online = await tx("runners")
        .whereRaw("heartbeat > " + expired)
        .orderBy("name")
        .pluck("name");
      const active = await tx("tasks").select(fields).where("status", "running").orderBy("runner");
      const recent = await tx("tasks")
        .select(fields)
        .orderBy("createdAt", "desc")
        .orderBy("id", "desc")
        .limit(100);
      const pending = await listRuns(tx).whereNotIn("runs.status", [...finished]);
      const done = await listRuns(tx)
        .whereIn("runs.status", [...finished])
        .limit(100);
      return {
        planning: await tx("turns").where({ status: "planning" }).pluck("projectId"),
        director: await coordinator(tx, null),
        capabilities: await liveCapabilities(tx),
        totals: await totals(tx),
        online,
        active,
        recent,
        queued: pending.filter((run) => run.status === "queued").length,
        workers,
        activity: await tx("activity").orderBy("id", "desc").limit(128),
        projects,
        runs: [...pending, ...done],
      };
    },
    { isolationLevel: "repeatable read", readOnly: true },
  );
}

// The local API and runner use a private socket. No API credential is written
// to PostgreSQL or sent to other processes over the floor event stream.
import { mkdirSync, lstatSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
export function controlPath() {
  const uid = process.getuid?.();
  if (uid === undefined) throw Error("Local settings require a POSIX runner.");
  const dir = path.join(tmpdir(), "workfloor-" + uid);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || stat.uid !== uid || stat.mode & 0o077)
    throw Error("Unsafe runner settings directory");
  const id = createHash("sha256")
    .update(process.env.DATABASE_URL ?? "default")
    .digest("hex")
    .slice(0, 24);
  return path.join(dir, id + ".sock");
}
