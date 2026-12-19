import type { Knex } from "knex";
import { defaultProject, runners } from "@workfloor/shared";

export async function up(db: Knex) {
  await db.schema.alterTable("runners", (t) => {
    t.string("displayName", 18);
    t.integer("avatar");
    t.text("role");
    t.text("instructions").notNullable().defaultTo("");
    t.enu("engine", ["cli", "api", "local"]).notNullable().defaultTo("local");
    t.text("model");
    t.jsonb("capabilities")
      .notNullable()
      .defaultTo(JSON.stringify({ cli: [], api: [], roots: ["default"] }));
  });
  for (const [avatar, name] of runners.entries()) {
    await db("runners")
      .where({ name })
      .update({
        displayName: name,
        avatar,
        role: ["Quality engineer", "Developer", "Designer", "Researcher"][avatar],
      });
  }
  await db.raw(
    'alter table runners alter column "displayName" set not null, alter column avatar set not null, alter column role set not null',
  );
  await db.raw('create unique index worker_display_name on runners(lower("displayName"))');
  await db.schema.createTable("projects", (t) => {
    t.uuid("id").primary().defaultTo(db.raw("gen_random_uuid()"));
    t.text("name").notNullable();
    t.text("description").notNullable().defaultTo("");
    t.text("workspace").notNullable().defaultTo("default");
    t.boolean("archived").notNullable().defaultTo(false);
    t.timestamp("createdAt").defaultTo(db.fn.now());
  });
  await db.raw("create unique index project_name on projects(lower(name))");
  await db("projects").insert({ id: defaultProject, name: "Workfloor" });
  await db.schema.createTable("runs", (t) => {
    t.uuid("id").primary().defaultTo(db.raw("gen_random_uuid()"));
    t.uuid("projectId").references("projects.id").notNullable();
    t.text("workspace").notNullable();
    t.text("title").notNullable();
    t.enu("status", [
      "queued",
      "review",
      "running",
      "paused",
      "completed",
      "failed",
      "cancelled",
    ]).notNullable();
    t.integer("step").notNullable().defaultTo(1);
    t.integer("total").notNullable().defaultTo(1);
    t.boolean("pauseRequested").notNullable().defaultTo(false);
    t.timestamp("createdAt").notNullable().defaultTo(db.raw("clock_timestamp()"));
    t.timestamp("updatedAt").notNullable().defaultTo(db.raw("clock_timestamp()"));
    t.index(["projectId", "createdAt", "id"]);
  });
  await db.schema.createTable("interventions", (t) => {
    t.increments("id");
    t.uuid("runId").notNullable().references("runs.id").index();
    t.text("action").notNullable();
    t.text("note").notNullable();
    t.integer("step").notNullable();
    t.timestamp("createdAt").notNullable().defaultTo(db.raw("clock_timestamp()"));
  });
  await db.raw(
    `INSERT INTO runs (id,"projectId",workspace,title,status,"createdAt","updatedAt")
     SELECT id,?,'default',title,status,"createdAt",coalesce("finishedAt","startedAt","createdAt") FROM tasks`,
    [defaultProject],
  );
  await db.schema.alterTable("tasks", (t) => {
    t.uuid("runId").references("runs.id");
    t.integer("step").notNullable().defaultTo(1);
    t.boolean("review").notNullable().defaultTo(false);
    t.timestamp("approvedAt");
    t.text("prompt").notNullable().defaultTo("");
    t.boolean("includePrevious").notNullable().defaultTo(false);
    t.text("instructions").notNullable().defaultTo("");
    t.text("feedback").notNullable().defaultTo("");
    t.enu("engine", ["local", "api", "cli"]).notNullable().defaultTo("local");
    t.text("model");
    t.integer("inputTokens");
    t.integer("outputTokens");
    t.unique(["runId", "step"]);
  });
  await db.raw('update tasks set "runId"=id');
  await db.raw(`alter table tasks alter column "runId" set not null, drop constraint tasks_kind_check,
    add constraint task_action check (kind in ('types','tests','todos','overview','dependencies','git','prompt'))`);
}

export async function down(db: Knex) {
  if (await db("tasks").where("kind", "prompt").first())
    throw new Error("Export and remove AI runs before reverting the workflow schema.");
  await db.raw(`alter table tasks drop constraint task_action, add constraint tasks_kind_check
    check (kind in ('types','tests','todos','overview','dependencies','git'))`);
  await db.schema.alterTable("tasks", (t) =>
    t.dropColumns(
      "runId",
      "step",
      "review",
      "approvedAt",
      "prompt",
      "includePrevious",
      "instructions",
      "feedback",
      "engine",
      "model",
      "inputTokens",
      "outputTokens",
    ),
  );
  await db.schema.dropTable("interventions").dropTable("runs").dropTable("projects");
  await db.schema.alterTable("runners", (t) =>
    t.dropColumns("displayName", "avatar", "role", "instructions", "engine", "model", "capabilities"),
  );
}
