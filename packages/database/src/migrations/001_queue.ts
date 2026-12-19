import type { Knex } from "knex";
import { runners, templates } from "@workfloor/shared";

export async function up(db: Knex) {
  await db.schema.createTable("runners", (t) => {
    t.text("name").primary();
    t.uuid("owner");
    t.timestamp("heartbeat", { useTz: true });
  });
  await db("runners").insert(runners.map((name) => ({ name })));
  await db.schema.createTable("tasks", (t) => {
    t.uuid("id").primary().defaultTo(db.raw("gen_random_uuid()"));
    t.string("title", 80).notNullable();
    t.enu("kind", Object.keys(templates)).notNullable();
    t.text("runner").references("name").inTable("runners").notNullable();
    t.enu("status", ["queued", "running", "completed", "failed", "cancelled"])
      .notNullable()
      .defaultTo("queued");
    t.text("output").notNullable().defaultTo("");
    t.timestamp("createdAt", { useTz: true }).notNullable().defaultTo(db.fn.now());
    t.timestamp("startedAt", { useTz: true });
    t.timestamp("finishedAt", { useTz: true });
    t.index(["runner", "status", "createdAt"]);
    t.index(["createdAt", "id"]);
  });
  await db.raw("CREATE UNIQUE INDEX one_running_per_runner ON tasks (runner) WHERE status = 'running'");
}

export async function down(db: Knex) {
  await db.schema.dropTable("tasks");
  await db.schema.dropTable("runners");
}
