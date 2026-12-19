import type { Knex } from "knex";

export async function up(db: Knex) {
  // All pre-existing projects used the same four desks. Keep that order for the office.
  await db.raw(`alter table projects add column team text[] not null
    default array['Nova','Atlas','Pixel','Sage']::text[] check (cardinality(team) between 1 and 32)`);
}
export async function down(db: Knex) {
  const changed = await db("projects")
    .whereRaw("team <> array['Nova','Atlas','Pixel','Sage']::text[]")
    .first();
  if (changed) throw new Error("Restore starter teams before reverting project assignments.");
  await db.schema.alterTable("projects", (t) => t.dropColumn("team"));
}
