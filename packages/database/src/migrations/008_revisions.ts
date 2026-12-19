import type { Knex } from "knex";
export async function up(db: Knex) {
  await db.raw(`alter table runs add column version integer not null default 1;
 alter table tasks add column retired boolean not null default false;
 alter table turns add column target jsonb,add column revision jsonb;
 alter table interventions add column version integer not null default 1`);
  await db.schema.createTable("revisions", (t) => {
    t.uuid("runId").references("runs.id").notNullable();
    t.integer("version").notNullable();
    t.integer("turnId").references("turns.id").notNullable().unique();
    t.jsonb("before").notNullable();
    t.jsonb("after").notNullable();
    t.timestamp("createdAt").defaultTo(db.fn.now());
    t.primary(["runId", "version"]);
  });
}
export async function down(db: Knex) {
  if (await db("turns").whereNotNull("target").first())
    throw new Error("Preserve run conversations before downgrading.");
  await db.schema.dropTable("revisions");
  await db.raw(
    "alter table runs drop column version;alter table tasks drop column retired;alter table turns drop column target,drop column revision;alter table interventions drop column version",
  );
}
