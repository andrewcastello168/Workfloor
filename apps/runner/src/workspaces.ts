import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { join } from "node:path";
import { lstat, mkdir, realpath, rm } from "node:fs/promises";
import { sourceInput, publication, repositoryName, type Publication } from "@workfloor/shared";
import { type connect } from "@workfloor/database";
import { type configuration } from "./providers";

type Config = ReturnType<typeof configuration>;
type DB = ReturnType<typeof connect>;
const run = promisify(execFile);
export const managed = (alias: string) => /^wf_[0-9a-f]{28}$/.test(alias);
function environment() {
  return {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    HTTPS_PROXY: process.env.HTTPS_PROXY,
    https_proxy: process.env.https_proxy ?? process.env.HTTPS_PROXY,
    NO_PROXY: process.env.NO_PROXY,
    SSL_CERT_FILE: process.env.SSL_CERT_FILE,
    GIT_SSL_CAINFO: process.env.SSL_CERT_FILE,
    GH_HOST: "github.com",
    GH_PROMPT_DISABLED: "1",
    GIT_TERMINAL_PROMPT: "0",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_ALLOW_PROTOCOL: "https",
    GIT_NO_REPLACE_OBJECTS: "1",
    GIT_LFS_SKIP_SMUDGE: "1",
    GIT_OPTIONAL_LOCKS: "0",
  };
}
async function git(cwd: string, ...args: string[]) {
  const credentials =
    process.env.WORKFLOOR_GITHUB === "1" ? ["-c", "credential.helper=!gh auth git-credential"] : [];
  const { stdout } = await run(
    "git",
    [
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "http.followRedirects=false",
      "-c",
      "user.name=WORKFLOOR",
      "-c",
      "user.email=runner@localhost",
      ...credentials,
      ...args,
    ],
    { cwd, env: environment(), timeout: 65000, maxBuffer: 512000 },
  );
  return stdout.trimEnd();
}
async function directory(storage: string) {
  const parent = join(storage, "projects");
  await mkdir(parent, { recursive: true, mode: 0o700 });
  if ((await realpath(parent)) !== parent) throw Error("Unexpected workspace directory");
  return parent;
}
function register(config: Config, id: string, path: string) {
  config.roots.set(id, path);
  config.capabilities.roots = [...config.roots.keys()];
  config.capabilities.repositories = [...new Set([...(config.capabilities.repositories ?? []), id])];
}
export async function restore(db: DB, config: Config) {
  if ([...config.roots.keys()].some(managed)) throw Error("Reserved workspace alias");
  if (!config.storage) return;
  const parent = await directory(config.storage);
  config.capabilities.managed = true;
  config.capabilities.publishing =
    process.env.WORKFLOOR_GITHUB === "1" &&
    (await run("gh", ["auth", "status", "--hostname", "github.com"], {
      env: environment(),
      timeout: 8000,
    }).then(
      () => true,
      () => false,
    ));
  for (const { workspace } of await db("projects")
    .whereIn("source", ["empty", "github"])
    .select("workspace")) {
    if (!managed(workspace)) continue;
    const root = join(parent, workspace);
    if (
      (await realpath(root).catch(() => null)) === root &&
      (await lstat(join(root, ".git")).catch(() => null))?.isDirectory()
    )
      register(config, workspace, root);
  }
}
export async function provision(db: DB, config: Config, input: unknown) {
  const data = sourceInput.parse(input);
  if (!config.storage || data.source === "local") throw Error();
  const workspace = "wf_" + randomUUID().replaceAll("-", "").slice(0, 28);
  const root = join(await directory(config.storage), workspace);
  await mkdir(root, { mode: 0o700 });
  try {
    if (data.source === "github") {
      await git(
        root,
        "clone",
        "--no-tags",
        "--single-branch",
        "--template=",
        "--",
        "https://github.com/" + data.repository + ".git",
        ".",
      );
    } else {
      await git(root, "init", "--template=", "-b", "main");
      await git(root, "commit", "--allow-empty", "--no-gpg-sign", "-m", "Initialize workspace");
    }
    await git(root, "rev-parse", "--verify", "HEAD^{commit}");
    const branch = await git(root, "symbolic-ref", "--short", "HEAD");
    if (!/^[a-zA-Z0-9_][a-zA-Z0-9_./-]{0,150}$/.test(branch)) throw Error();
    const [project] = await db("projects")
      .insert({ ...data, workspace, branch, team: [] })
      .returning("*");
    register(config, workspace, root);
    return project;
  } catch (err) {
    // Only remove the fresh, unregistered directory created above.
    await rm(root, { recursive: true, force: true });
    throw err;
  }
}
type PublishRequest = {
  cwd: string;
  repo: string;
  branch: string;
  commit: string;
  base: string;
  head: string;
  description: string;
};
async function pushDraft({ cwd, repo, branch, commit, base, head, description }: PublishRequest) {
  const remote = "https://github.com/" + repo + ".git";
  const ref = "refs/heads/" + branch;
  if ((await git(cwd, "ls-remote", "--refs", remote, ref)) !== base + "\t" + ref)
    throw Error("Remote changed");
  // Only push a fixed, reviewed SHA to a dedicated branch. Never force or merge.
  await git(cwd, "push", "--no-follow-tags", remote, commit + ":refs/heads/" + head);
  const { stdout } = await run(
    "gh",
    [
      "pr",
      "create",
      "--draft",
      "--repo",
      "github.com/" + repo,
      "--base",
      branch,
      "--head",
      head,
      "--title",
      "Review WORKFLOOR checkpoint " + commit.slice(0, 10),
      "--body",
      description,
    ],
    { cwd, env: environment(), timeout: 25000 },
  );
  return stdout.trim();
}
export async function publish(db: DB, config: Config, body: Publication, deliver = pushDraft) {
  const { id, repository, commit } = publication.parse(body);
  if (!config.storage || !config.capabilities.publishing) throw Error();
  const task = await db("tasks as t")
    .join("runs as r", "r.id", "t.runId")
    .join("projects as p", "p.id", "r.projectId")
    .where({
      "t.id": id,
      "t.status": "completed",
      "t.kind": "prompt",
      "t.retired": false,
      "r.status": "completed",
      "r.outcome": "accepted",
      "p.archived": false,
      "p.source": "github",
      "p.repository": repository,
    })
    .whereRaw("r.workspace = p.workspace")
    .first("t.*", "p.repository", "p.branch", "p.workspace");
  if (
    !task ||
    !managed(task.workspace) ||
    !task.approvedAt ||
    task.checkpoint?.commit !== commit ||
    task.checkpoint.folder !== id
  )
    throw Error("Unapproved");
  const repo = repositoryName.parse(task.repository);
  if (task.publication?.startsWith("https://")) return { url: task.publication };
  const cwd = join(config.storage, id);
  if ((await realpath(cwd)) !== cwd || !(await lstat(join(cwd, ".git"))).isDirectory()) throw Error();
  const base = task.checkpoint.base;
  if (
    !/^[a-f0-9]{40}$/.test(base) ||
    (await git(cwd, "rev-list", "--parents", "-1", commit)) !== commit + " " + base
  )
    throw Error();
  const paths = (await git(cwd, "diff", "--name-only", "--no-renames", base, commit)).split("\n");
  const stats = await git(cwd, "diff", "--numstat", "--no-ext-diff", "--no-textconv", base, commit);
  if (
    !paths.length ||
    /^-\t-\t/m.test(stats) ||
    paths.some((p) => !task.files.includes(p)) ||
    (await git(cwd, "diff", "--no-ext-diff", "--no-textconv", base, commit)) !== task.output
  )
    throw Error("Review required");
  const head = "workfloor/" + id;
  const verification = await db("verifications")
    .where({ taskId: id, commit })
    .orderBy("id", "desc")
    .limit(10)
    .select("kind", "status");
  const description = [
    "Reviewed checkpoint `" + commit + "` from run " + task.runId + ".",
    "Approved files",
    ...paths.map((p) => "- `" + p + "`"),
    verification.length
      ? "Checkpoint checks, newest first\n" +
        verification.map((v) => "- " + v.kind + " · " + v.status).join("\n")
      : "No checkpoint checks were recorded.",
    "Review the diff and run CI before merging.",
  ].join("\n\n");
  if (!(await db("tasks").where({ id }).whereNull("publication").update({ publication: "publishing" })))
    throw Error("Already publishing");
  try {
    const url = await deliver({ cwd, repo, branch: task.branch, commit, head, base, description });
    if (
      !url.toLowerCase().startsWith("https://github.com/" + repo.toLowerCase() + "/pull/") ||
      !/^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+$/.test(url)
    )
      throw Error();
    await db("tasks").where({ id }).update({ publication: url });
    return { url };
  } catch (err) {
    await db("tasks").where({ id, publication: "publishing" }).update({ publication: null });
    throw err;
  }
}
