import type { Knex } from "knex";
export async function up(db: Knex) {
  await db.schema.createTable("activity", (t) => {
    t.increments("id");
    t.uuid("projectId").notNullable();
    t.uuid("runId").notNullable();
    t.uuid("taskId").notNullable();
    t.text("worker").notNullable();
    t.text("label").notNullable();
    t.text("event").notNullable();
    t.timestamp("createdAt").notNullable().defaultTo(db.raw("clock_timestamp()"));
    t.index(["projectId", "id"]);
  });
  // The log and task transition commit together. No provider text or file content.
  await db.raw(`CREATE FUNCTION record_activity() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
 INSERT INTO activity ("projectId","runId","taskId",worker,label,event)
 SELECT r."projectId",r.id,NEW.id,w."displayName",r.title,
 CASE WHEN OLD.runner<>NEW.runner THEN 'reassigned'
 WHEN OLD."approvedAt" is null and NEW."approvedAt" is not null THEN 'approved'
 ELSE NEW.status END
 FROM runs r JOIN runners w ON w.name=NEW.runner WHERE r.id=NEW."runId";
 RETURN NEW;
 END; $$;
 CREATE TRIGGER task_activity AFTER UPDATE ON tasks FOR EACH ROW
 WHEN (OLD.status IS DISTINCT FROM NEW.status OR OLD.runner IS DISTINCT FROM NEW.runner OR OLD."approvedAt" IS DISTINCT FROM NEW."approvedAt")
 EXECUTE FUNCTION record_activity();`);
}
export async function down(db: Knex) {
  await db.raw("drop trigger task_activity on tasks; drop function record_activity()");
  await db.schema.dropTable("activity");
}
