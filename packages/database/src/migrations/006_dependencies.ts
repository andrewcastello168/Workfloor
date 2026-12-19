import type { Knex } from "knex";
export async function up(db: Knex) {
  await db.raw(`alter table tasks add column "dependsOn" integer[] not null default '{}';
 update tasks set "dependsOn"=array[step-1] where step>1;
 alter table runs add column completed integer not null default 0;
 update runs r set completed=(select count(*) from tasks where "runId"=r.id and status='completed')`);
}
export async function down(db: Knex) {
  if (await db("tasks").whereRaw(`step>1 and "dependsOn" <> array[step-1]`).first())
    throw new Error("Cannot downgrade a task graph.");
  await db.schema.alterTable("tasks", (t) => t.dropColumn("dependsOn"));
  await db.schema.alterTable("runs", (t) => t.dropColumn("completed"));
}
