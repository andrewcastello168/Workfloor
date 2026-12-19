import type { Knex } from "knex";
export async function up(db: Knex) {
  await db.schema.alterTable("turns", (t) => {
    t.jsonb("proposal");
    t.text("decision");
    t.uuid("runId").references("runs.id");
  });
}
export async function down(db: Knex) {
  if (await db("turns").whereNotNull("proposal").first())
    throw new Error("Export proposals before downgrade.");
  await db.schema.alterTable("turns", (t) => t.dropColumns("proposal", "decision", "runId"));
}
