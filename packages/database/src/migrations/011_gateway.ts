import type { Knex } from "knex";
async function engines(db: Knex, custom: boolean) {
  for (const table of ["runners", "tasks"]) {
    await db.raw(
      "alter table ?? drop constraint ??, add constraint ?? check (engine in ('local','cli','api','claude','anthropic'" +
        (custom ? ",'custom'" : "") +
        "))",
      [table, table + "_engine_check", table + "_engine_check"],
    );
  }
}
export async function up(db: Knex) {
  await engines(db, true);
}
export async function down(db: Knex) {
  if (
    (await db("preferences").whereRaw("settings -> 'gateway' is not null").first()) ||
    (await db("turns").where({ engine: "custom" }).first())
  )
    throw Error("Export custom gateway configuration and conversation history before downgrade.");
  await engines(db, false);
}
