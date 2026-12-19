import type { Knex } from "knex";
export async function up(db: Knex) {
  await db.raw(`alter table tasks add column files text[] not null default '{}',add column checkpoint jsonb`);
}
export async function down(db: Knex) {
  if (await db("tasks").whereRaw("cardinality(files)>0").first())
    throw new Error("Preserve checkpoint metadata before downgrade.");
  await db.schema.alterTable("tasks", (t) => t.dropColumns("files", "checkpoint"));
}
