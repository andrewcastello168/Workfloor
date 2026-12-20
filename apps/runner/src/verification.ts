import { mkdtemp, lstat, realpath, rm } from "node:fs/promises";
import { join } from "node:path";
import { verification } from "@workfloor/shared";
import type { connect } from "@workfloor/database";
import { git } from "./coding";
import { isolatedCheck } from "./execute";
import type { configuration } from "./providers";

// Explicit review action, separate from orchestration and normal source checks.
// No path, image or script supplied by the browser is executed.
export async function verifyCheckpoint(
  db: ReturnType<typeof connect>,
  config: ReturnType<typeof configuration>,
  input: unknown,
) {
  const { id: taskId, kind, commit } = verification.parse(input);
  const storage = config.storage;
  const image = process.env.WORKFLOOR_CHECK_IMAGE;
  if (!storage || !image) throw Error("Verification disabled");
  const checkpoint = join(storage, taskId);
  const id = await db.transaction(async (tx) => {
    const task = await tx("tasks")
      .where({ id: taskId, status: "completed", retired: false, kind: "prompt" })
      .first();
    if (!task?.approvedAt || task.checkpoint?.commit !== commit || task.checkpoint.folder !== taskId)
      throw Error("Unknown checkpoint");
    const run = await tx("runs")
      .where({ id: task.runId, status: "completed" })
      .whereNull("outcome")
      .forUpdate()
      .first();
    if (
      !run ||
      !(await tx("projects").where({ id: run.projectId, archived: false, workspace: run.workspace }).first())
    )
      throw Error("Review closed");
    if ((await realpath(checkpoint)) !== checkpoint || !(await lstat(join(checkpoint, ".git"))).isDirectory())
      throw Error();
    const [row] = await tx("verifications")
      .insert({ taskId, commit, kind, image, status: "running" })
      .returning("id");
    return row.id as number;
  });
  async function inspect() {
    const root = await mkdtemp(join(storage!, "check-"));
    try {
      const signal = AbortSignal.timeout(180000);
      await git(
        root,
        signal,
        "clone",
        "--template=",
        "--no-local",
        "--no-tags",
        "--no-checkout",
        "--",
        checkpoint,
        ".",
      );
      await git(root, signal, "checkout", "--detach", commit);
      if ((await git(root, signal, "rev-parse", "HEAD")) !== commit) throw Error();
      // Expose the exact tree to the image, without local Git metadata or untracked files.
      await rm(join(root, ".git"), { recursive: true });
      return await isolatedCheck(root, kind, signal);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
  const completion = inspect()
    .catch(() => ({ status: "failed", output: "Could not prepare or check the isolated commit." }))
    .then((result) =>
      db("verifications")
        .where({ id, status: "running" })
        .update({
          status: result.status,
          output: result.output.replaceAll("\0", "�"),
          finishedAt: db.fn.now(),
        }),
    );
  return { id, completion };
}
