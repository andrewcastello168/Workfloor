import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { claim, connect, finish, release, repoRoot } from "@workfloor/database";
import { runners, type Runner } from "@workfloor/shared";
import { execute } from "./execute";

const db = connect();
const root = process.env.WORKFLOOR_ROOT || repoRoot;
let stopping = false;
process.on("SIGTERM", () => {
  stopping = true;
});
process.on("SIGINT", () => {
  stopping = true;
});

async function work(runner: Runner) {
  let owner = randomUUID();
  while (!stopping) {
    try {
      const task = await claim(db, runner, owner);
      if (!task) {
        await delay(1000);
        continue;
      }
      console.log(runner, task.id, task.kind);
      const lease = owner;
      const heartbeat = setInterval(() => {
        db("runners")
          .where({ name: runner, owner: lease })
          .update({ heartbeat: db.fn.now() })
          .catch(console.error);
      }, 4000);
      try {
        const result = await execute(root, task.kind);
        await finish(db, runner, owner, task.id, result);
      } finally {
        clearInterval(heartbeat);
      }
    } catch (error) {
      console.error(runner, error);
      // On ambiguous commit, let the lease expire before taking more work.
      owner = randomUUID();
      await delay(3000);
    }
  }
  await release(db, owner);
}

console.log("Running workspace checks in", root);
void Promise.all(runners.map(work)).finally(() => db.destroy());
