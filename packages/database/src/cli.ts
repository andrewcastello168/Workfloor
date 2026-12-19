import { runners, templates, type Kind } from "@workfloor/shared";
import { connect, enqueue } from "./index";

const db = connect();

async function main() {
  switch (process.argv[2]) {
    case "migrate":
      console.log("Applied migrations", (await db.migrate.latest())[1]);
      break;
    case "rollback":
      console.log("Rolled back", (await db.migrate.rollback())[1]);
      break;
    case "seed":
      await db.transaction(async (tx) => {
        await tx.raw("LOCK TABLE tasks IN SHARE ROW EXCLUSIVE MODE");
        if (await tx("tasks").first()) return;
        const kinds = Object.keys(templates) as Kind[];
        for (const [index, kind] of kinds.reverse().entries()) {
          const task = await enqueue(tx, { kind, runner: runners[index % runners.length] });
          await tx("tasks")
            .where({ id: task.id })
            .update({ createdAt: tx.raw("clock_timestamp()") });
        }
      });
      break;
    default:
      throw new Error("Expected migrate, rollback or seed");
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.destroy());
