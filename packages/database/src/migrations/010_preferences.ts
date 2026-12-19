import type { Knex } from "knex";
export async function up(db: Knex) {
  for (const table of ["tasks", "runners"]) {
    await db.raw(
      "alter table ?? drop constraint ??, add constraint ?? check (engine in ('local','cli','api','claude','anthropic')), add column effort text",
      [table, table + "_engine_check", table + "_engine_check"],
    );
  }
  await db.raw(`alter table runners add column permissions jsonb not null default '{"checks":true,"edits":false}';
  alter table tasks add column identity jsonb;
  drop index worker_display_name;
  create table preferences (id integer primary key check(id=1), settings jsonb not null)`);
}
export async function down(db: Knex) {
  for (const table of ["runners", "tasks"]) {
    if (await db(table).whereNotNull("effort").orWhereIn("engine", ["claude", "anthropic"]).first())
      throw Error("Export provider settings and task history before downgrade.");
    await db.raw(
      "alter table ?? drop constraint ??, add constraint ?? check (engine in ('local','cli','api')), drop column effort",
      [table, table + "_engine_check", table + "_engine_check"],
    );
  }
  if (
    (await db("tasks as t")
      .join("runners as r", "t.runner", "r.name")
      .whereNotNull("identity")
      .whereRaw(
        `identity <> jsonb_build_object('displayName',r."displayName",'avatar',r.avatar,'role',r.role)`,
      )
      .first("t.id")) ||
    (await db("preferences").first()) ||
    (await db("runners").whereRaw(`permissions <> '{"checks":true,"edits":false}'::jsonb`).first())
  )
    throw Error("Export custom preferences before downgrade.");
  await db.raw('create unique index worker_display_name on runners(lower("displayName"))');
  await db.raw(
    "alter table runners drop column permissions; alter table tasks drop column identity; drop table preferences",
  );
}
