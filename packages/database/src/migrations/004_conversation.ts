import type { Knex } from "knex";
export async function up(db: Knex) {
  await db.schema.createTable("turns", (t) => {
    t.increments("id");
    t.uuid("projectId").references("projects.id").notNullable();
    t.text("message").notNullable();
    t.text("reply").notNullable().defaultTo("");
    t.text("engine").notNullable();
    t.text("model").notNullable();
    t.text("status").notNullable().defaultTo("queued");
    t.integer("inputTokens");
    t.integer("outputTokens");
    t.timestamp("createdAt").defaultTo(db.fn.now());
    t.timestamp("startedAt");
    t.index(["projectId", "id"]);
  });
  await db.raw(
    `create unique index one_planner_turn on turns ("projectId") where status in ('queued','planning')`,
  );
}
export async function down(db: Knex) {
  if (await db("turns").first()) throw new Error("Back up conversations before downgrading.");
  await db.schema.dropTable("turns");
}
