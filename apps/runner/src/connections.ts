import { verifyCheckpoint } from "./verification";
import { provision, restore, publish } from "./workspaces";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { accessSync, constants, existsSync, realpathSync, unlinkSync } from "node:fs";
import { createConnection } from "node:net";
import { delimiter, join, isAbsolute } from "node:path";
import { promisify } from "node:util";
import { controlPath, type connect } from "@workfloor/database";
import {
  available,
  providers,
  effortSchema,
  model,
  setupInput,
  type Connection,
  type Capabilities,
  type Provider,
  type Planner,
  type Setup,
  type SetupInput,
  type Effort,
} from "@workfloor/shared";
import { discoverGateway, endpoint } from "./gateway";
import { cliEnvironment, models, type configuration } from "./providers";

type Config = ReturnType<typeof configuration>;
type DB = ReturnType<typeof connect>;
type Preferences = {
  gateway?: Capabilities["gateway"];
  planner?: Planner | null;
  enabled?: Partial<Record<Provider, string[]>>;
};
const run = promisify(execFile);

function installed(name: string, roots: Map<string, string>) {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!isAbsolute(dir)) continue;
    try {
      const file = realpathSync(join(dir, name));
      if (dir.includes("node_modules") || [...roots.values()].some((root) => file.startsWith(root + "/")))
        continue;
      accessSync(file, constants.X_OK);
      return file;
    } catch {
      continue;
    }
  }
}

export async function catalog(engine: "api" | "anthropic", key: string) {
  const open = engine === "api";
  const url = new URL(open ? "https://api.openai.com/v1/models" : "https://api.anthropic.com/v1/models");
  const ids = new Set<string>();
  const signal = AbortSignal.timeout(8000);
  for (let i = 0; i < 10; i++) {
    const res = await fetch(url, {
      redirect: "error",
      signal,
      headers: open
        ? { Authorization: "Bearer " + key }
        : { "x-api-key": key, "anthropic-version": "2023-06-01" },
    });
    if (!res.ok) throw Error("Catalog unavailable");
    const page = (await res.json()) as { data: { id: string }[]; has_more?: boolean; last_id?: string };
    for (const item of page.data) if (model.safeParse(item.id).success) ids.add(item.id);
    if (open || !page.has_more || !page.last_id) break;
    url.searchParams.set("after_id", page.last_id);
  }
  return [...ids].sort();
}

async function probe(
  engine: "cli" | "claude",
  bin: string | undefined,
  efforts: Record<string, Effort[]>,
): Promise<Connection> {
  if (!bin) return { status: "missing", catalog: [] };
  const options = { timeout: 6000, maxBuffer: 8_000_000, env: cliEnvironment() };
  try {
    const result = await run(
      bin,
      engine === "cli" ? ["login", "status"] : ["auth", "status", "--json"],
      options,
    );
    if (engine === "claude" && !JSON.parse(result.stdout).loggedIn) throw Error();
  } catch {
    return { status: "signed-out", catalog: [] };
  }
  const names: string[] = [];
  if (engine === "cli") {
    try {
      const result = await run(bin, ["debug", "models"], options);
      for (const row of JSON.parse(result.stdout).models) {
        if (!model.safeParse(row.slug).success || row.visibility !== "list") continue;
        names.push(row.slug);
        efforts["cli/" + row.slug] = (row.supported_reasoning_levels ?? [])
          .map((v: { effort: string }) => v.effort)
          .filter((v: string) => effortSchema.safeParse(v).success);
      }
    } catch {
      /* Older CLIs require an explicit allowlist. */
    }
  }
  return { source: "cli", status: "ready", catalog: names };
}

export async function settings(db: DB, config: Config, env: NodeJS.ProcessEnv, discover = discoverGateway) {
  const saved: Preferences = (await db("preferences").where({ id: 1 }).first())?.settings ?? {};
  const planned = config.capabilities.planner;
  const caps = config.capabilities;
  const restricted = {
    cli: models(env.WORKFLOOR_CLI_MODELS),
    api: models(env.WORKFLOOR_API_MODELS),
    claude: models(env.WORKFLOOR_CLAUDE_MODELS),
    anthropic: models(env.WORKFLOOR_ANTHROPIC_MODELS),
    custom: [] as string[],
  };
  const connections = {} as Setup["connections"];
  const session: Partial<Record<"api" | "anthropic", string>> = {};
  const preferences = async () =>
    db("preferences").insert({ id: 1, settings: saved }).onConflict("id").merge();
  const efforts: Record<string, Effort[]> = {};
  for (const [id, list] of Object.entries(JSON.parse(env.WORKFLOOR_REASONING || "{}"))) {
    if (id.startsWith("api/") && Array.isArray(list)) efforts[id] = list.map((v) => effortSchema.parse(v));
  }
  caps.efforts = efforts;
  caps.gateway = saved.gateway;
  function publish() {
    for (const engine of providers) {
      const connection = connections[engine];
      const limit = restricted[engine];
      const enabled = limit.length ? limit : (saved.enabled?.[engine] ?? []);
      const manual = (engine === "claude" || engine === "cli") && !connection.catalog.length;
      connection.restricted = !!limit.length;
      caps[engine] =
        connection.status === "ready"
          ? enabled.filter((id) => manual || connection.catalog.includes(id))
          : [];
    }
    const planner = saved.planner === undefined ? planned : saved.planner;
    caps.planner = planner && available(caps, planner) ? planner : undefined;
  }
  async function refresh() {
    config.bin = env.WORKFLOOR_CODEX_BIN || installed("codex", config.roots);
    config.claude = env.WORKFLOOR_CLAUDE_BIN || installed("claude", config.roots);
    caps.repositories = [...config.roots]
      .filter(([, dir]) => existsSync(join(dir, ".git")))
      .map(([alias]) => alias);
    for (const name of Object.keys(efforts)) if (name.startsWith("cli/")) delete efforts[name];
    await Promise.all(
      providers.map(async (engine) => {
        if (engine === "cli" || engine === "claude") {
          connections[engine] = await probe(engine, engine === "cli" ? config.bin : config.claude, efforts);
          return;
        }
        if (engine === "custom") {
          if (!config.gateway) {
            connections.custom = { status: "unconfigured", catalog: [] };
            return;
          }
          try {
            connections.custom = {
              source: "session",
              status: "ready",
              catalog: await discover(config.gateway),
            };
          } catch {
            connections.custom = { source: "session", status: "unavailable", catalog: [] };
          }
          return;
        }
        const key = session[engine] ?? (engine === "api" ? env.OPENAI_API_KEY : env.ANTHROPIC_API_KEY);
        if (engine === "api") config.key = key;
        else config.anthropic = key;
        const source = session[engine] ? "session" : "environment";
        if (!key) {
          connections[engine] = { status: "unconfigured", catalog: [] };
          return;
        }
        try {
          connections[engine] = { source, status: "ready", catalog: await catalog(engine, key) };
        } catch {
          connections[engine] = { source, status: "unavailable", catalog: [] };
        }
      }),
    );
    publish();
  }
  await refresh();
  let busy = false;
  return async (command?: SetupInput): Promise<Setup> => {
    if (command) {
      if (busy) throw Error("Busy");
      busy = true;
      try {
        if (command.action === "gateway") {
          const info = endpoint(command.gateway);
          // An approved task must never silently move to a different host.
          if (saved.gateway && saved.gateway.base !== info.base) throw Error("Different endpoint");
          const gateway = { ...info, key: command.key };
          const catalog = await discover(gateway);
          const next = { ...saved, gateway: info };
          await db("preferences").insert({ id: 1, settings: next }).onConflict("id").merge();
          saved.gateway = info;
          caps.gateway = info;
          config.gateway = gateway;
          connections.custom = { source: "session", status: "ready", catalog };
        } else if (command.action === "connect") {
          const { engine, key } = command;
          const names = await catalog(engine, key);
          session[engine] = key;
          if (engine === "api") config.key = key;
          else config.anthropic = key;
          connections[engine] = { status: "ready", catalog: names, source: "session" };
        } else if (command.action === "forget") {
          if (command.engine === "custom") {
            config.gateway = undefined;
            caps.custom = [];
          } else delete session[command.engine];
          await refresh();
        } else if (command.action === "refresh") {
          await refresh();
        } else if (command.action === "disable") {
          const { engine, model: id } = command;
          const current = caps.planner;
          if (
            restricted[engine].length ||
            !saved.enabled?.[engine]?.includes(id) ||
            (current?.engine === engine && current.model === id)
          )
            throw Error("Protected model");
          saved.enabled[engine] = saved.enabled[engine].filter((model) => model !== id);
          await preferences();
        } else if (command.action === "enable") {
          const { engine, model: id } = command;
          const info = connections[engine];
          if (
            info.status !== "ready" ||
            info.restricted ||
            (!info.catalog.includes(id) &&
              (info.catalog.length || engine === "api" || engine === "anthropic" || engine === "custom"))
          )
            throw Error("Unsupported model");
          saved.enabled ??= {};
          saved.enabled[engine] = [...new Set([...(saved.enabled[engine] ?? []), id])];
          await preferences();
        } else if (command.action === "planner") {
          if (command.planner && !available(caps, command.planner)) throw Error("Unavailable planner");
          saved.planner = command.planner;
          await preferences();
        }
        publish();
        // Make settings changes visible to admission checks before returning.
        await db("headquarters").where({ id: 1 }).update({ capabilities: caps });
        await db("runners")
          .whereRaw("heartbeat > now() - interval '15 seconds'")
          .update({ capabilities: caps });
      } finally {
        busy = false;
      }
    }
    return { capabilities: caps, connections };
  };
}

export async function startControl(db: DB, config: Config) {
  const path = controlPath();
  if (existsSync(path)) {
    await new Promise<void>((resolve, reject) => {
      const socket = createConnection(path);
      socket.on("connect", () => {
        socket.destroy();
        reject(Error("A local runner already owns this database."));
      });
      socket.on("error", (e) => {
        if ((e as NodeJS.ErrnoException).code !== "ECONNREFUSED") return reject(e);
        unlinkSync(path);
        resolve();
      });
    });
  }
  await restore(db, config);
  await db("verifications").where({ status: "running" }).update({
    status: "failed",
    output: "The runner stopped before recording a result.",
    finishedAt: db.fn.now(),
  });
  config.capabilities.verification = !!(config.storage && process.env.WORKFLOOR_CHECK_IMAGE);
  const update = await settings(db, config, process.env);
  const server = createServer(async (req, res) => {
    try {
      if (
        !["/", "/workspace", "/publish", "/verify"].includes(req.url ?? "") ||
        !["POST", "GET"].includes(req.method ?? "")
      )
        throw Error();
      let body = "";
      for await (const part of req) {
        body += part;
        if (body.length > 4096) throw Error();
      }
      if (req.method === "POST" && req.url !== "/") {
        const input = JSON.parse(body);
        if (req.url === "/verify") {
          const check = await verifyCheckpoint(db, config, input);
          void check.completion.catch(() => console.error("Unable to record checkpoint check."));
          res.end(JSON.stringify({ id: check.id }));
          return;
        }
        const output =
          req.url === "/workspace" ? await provision(db, config, input) : await publish(db, config, input);
        if (req.url === "/workspace")
          await db("headquarters").where({ id: 1 }).update({ capabilities: config.capabilities });
        res.end(JSON.stringify(output));
        return;
      }
      const state = await update(req.method === "POST" ? setupInput.parse(JSON.parse(body)) : undefined);
      res.end(JSON.stringify(state));
    } catch {
      res.writeHead(400).end();
    }
  });
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(path, resolve));
  return server;
}
