import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { claim, connect, enqueue, finish, snapshot } from "@workfloor/database";

test("competing owners, lease recovery and stale results", async (t) => {
  const admin = connect();
  const schema = "test_" + randomUUID().replaceAll("-", "");
  await admin.schema.createSchema(schema);
  const db = connect(undefined, [schema]);
  t.after(async () => {
    await db.destroy();
    await admin.raw("DROP SCHEMA ?? CASCADE", [schema]);
    await admin.destroy();
  });
  await db.migrate.latest();
  const job = await enqueue(db, { kind: "types", runner: "Nova" });
  assert.equal((await snapshot(db)).queued, 1);
  const owners = [randomUUID(), randomUUID()];
  const results = await Promise.all(owners.map((id) => claim(db, "Nova", id)));
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal((await snapshot(db)).active[0].id, job.id);
  await db("runners").update({ heartbeat: new Date(0) });
  const newOwner = randomUUID();
  assert.equal((await claim(db, "Nova", newOwner))?.id, job.id);
  const result = { status: "completed" as const, output: "verified" };
  assert.equal(await finish(db, "Nova", owners[results.findIndex(Boolean)], job.id, result), 0);
  assert.equal(await finish(db, "Nova", newOwner, job.id, result), 1);
  assert.equal((await snapshot(db)).recent[0].status, "completed");
  assert.equal((await db("tasks").first()).output, "verified");
  await db.migrate.rollback();
  assert.equal(await db.schema.hasTable("tasks"), false);
});
