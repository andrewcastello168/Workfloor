import type { Knex } from "knex";

const lead = { displayName: "Alex", avatar: 1, instructions: "", planner: null };
const seed = ["Developer", "Quality engineer", "Designer", "Technical writer"].map((role, avatar) => ({
  profile: {
    displayName: ["Dev", "Quinn", "Mia", "Kai"][avatar],
    role,
    avatar,
    instructions: "",
    engine: "local",
    model: null,
    permissions: { checks: true, edits: false },
  },
}));
export async function up(db: Knex) {
  await db.schema.createTable("headquarters", (t) => {
    t.integer("id").primary();
    t.timestamp("heartbeat", { useTz: true });
    t.jsonb("capabilities");
    t.jsonb("lead").notNullable();
  });
  await db("headquarters").insert({ id: 1, lead: { ...lead, displayName: "Arthur", avatar: 4 } });
  await db.schema.alterTable("projects", (t) => {
    t.jsonb("lead").notNullable().defaultTo(JSON.stringify(lead));
    t.text("source").notNullable().defaultTo("local");
    t.text("repository");
    t.text("branch");
    t.integer("capacity").notNullable().defaultTo(1);
  });
  await db.raw(`alter table projects drop constraint projects_team_check,
 add constraint projects_team_check check(cardinality(team) between 0 and 32);
 update projects set capacity=1+cardinality(team);
 create function retain_capacity() returns trigger language plpgsql as $$
 begin
 new.capacity=greatest(new.capacity,1+cardinality(new.team));
 return new;
 end; $$;
 create trigger retain_capacity before insert or update of team on projects for each row execute function retain_capacity();
 alter table turns alter column "projectId" drop not null;
 create unique index director_pending on turns ((1)) where "projectId" is null and status in ('queued','planning');
 alter table turns add constraint director_readonly check ("projectId" is not null or (proposal is null and revision is null and target is null and "runId" is null))`);
  await db.schema.createTable("templates", (t) => {
    t.uuid("id").primary().defaultTo(db.raw("gen_random_uuid()"));
    t.jsonb("profile").notNullable();
  });
  await db("templates").insert(seed);
  await db.schema.createTable("verifications", (t) => {
    t.increments("id");
    t.uuid("taskId").notNullable().references("id").inTable("tasks").index();
    t.text("commit").notNullable();
    t.text("image").notNullable();
    t.enu("kind", ["tests", "types"]).notNullable();
    t.enu("status", ["running", "completed", "failed"]).notNullable();
    t.timestamp("startedAt").defaultTo(db.fn.now());
    t.timestamp("finishedAt");
    t.text("output");
  });
  await db.raw(`create unique index one_checkpoint_check on verifications("taskId") where status='running'`);
  await db.schema.alterTable("runs", (t) => t.text("outcome"));
  await db.schema.alterTable("tasks", (t) => t.text("publication"));
}
export async function down(db: Knex) {
  const rows = await db("templates");
  if (
    rows.length !== seed.length ||
    (await db("verifications").first()) ||
    (await db("templates")
      .whereNotIn(
        "profile",
        seed.map((s) => JSON.stringify(s.profile)),
      )
      .first()) ||
    (await db("turns").whereNull("projectId").first()) ||
    (await db("runs").whereNotNull("outcome").first()) ||
    (await db("tasks").whereNotNull("publication").first()) ||
    (await db("headquarters")
      .whereNot("lead", JSON.stringify({ ...lead, displayName: "Arthur", avatar: 4 }))
      .first()) ||
    (await db("projects")
      .whereNot("source", "local")
      .orWhereNot("lead", JSON.stringify(lead))
      .orWhereRaw("cardinality(team)=0 or capacity>1+cardinality(team)")
      .first())
  )
    throw new Error("Back up HQ data before downgrading.");
  await db.raw(`drop table headquarters,templates,verifications;
 drop trigger retain_capacity on projects; drop function retain_capacity();
 alter table projects drop constraint projects_team_check, add constraint projects_team_check check(cardinality(team) between 1 and 32),
 drop column lead,drop column source,drop column branch,drop column repository,drop column capacity;
 drop index director_pending;
 alter table turns drop constraint director_readonly,alter column "projectId" set not null;
 alter table runs drop column outcome;
 alter table tasks drop column publication`);
}
