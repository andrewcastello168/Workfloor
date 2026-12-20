import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { managed } from "./workspaces";
import { spawn } from "node:child_process";
import { accessSync, constants, realpathSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import type { Job, Result } from "@workfloor/database";
import { chatCompletion, type Gateway } from "./gateway";
import {
  available,
  model as modelId,
  providers,
  type Effort,
  type Capabilities,
  type Provider,
} from "@workfloor/shared";

export function models(list: string | undefined) {
  const names =
    list
      ?.split(",")
      .map((item) => item.trim())
      .filter(Boolean) ?? [];
  if (names.some((s) => !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(s)))
    throw new Error("Invalid model allowlist");
  return [...new Set(names)];
}

export function configuration(root: string, env: NodeJS.ProcessEnv) {
  const roots = new Map<string, string>();
  const extra: unknown = JSON.parse(env.WORKFLOOR_WORKSPACES || "{}");
  if (!extra || Array.isArray(extra) || typeof extra !== "object" || "default" in extra)
    throw new Error("Invalid workspace map");
  for (const [alias, path] of Object.entries({ default: root, ...extra })) {
    if (
      !/^[a-zA-Z0-9_-]{1,32}$/.test(alias) ||
      typeof path !== "string" ||
      !isAbsolute(path) ||
      !statSync(path).isDirectory()
    )
      throw new Error("Expected an alias and absolute workspace directory");
    roots.set(alias, realpathSync(path));
  }
  const bin = env.WORKFLOOR_CODEX_BIN;
  if (bin) {
    if (!isAbsolute(bin) || !statSync(bin).isFile())
      throw new Error("Configure an absolute Codex executable path");
    accessSync(bin, constants.X_OK);
  }
  const claude = env.WORKFLOOR_CLAUDE_BIN;
  if (claude) {
    if (!isAbsolute(claude) || !statSync(claude).isFile())
      throw Error("Configure an absolute Claude Code executable path");
    accessSync(claude, constants.X_OK);
  }
  const capabilities: Capabilities = {
    claude: claude ? models(env.WORKFLOOR_CLAUDE_MODELS) : [],
    anthropic: env.ANTHROPIC_API_KEY ? models(env.WORKFLOOR_ANTHROPIC_MODELS) : [],
    roots: [...roots.keys()],
    cli: bin ? models(env.WORKFLOOR_CLI_MODELS) : [],
    api: env.OPENAI_API_KEY ? models(env.WORKFLOOR_API_MODELS) : [],
  };
  if (env.WORKFLOOR_PLANNER) {
    const [name, ...parts] = env.WORKFLOOR_PLANNER.split("/");
    const model = parts.join("/");
    const engine = name as Provider;
    if (!providers.includes(engine) || !modelId.safeParse(model).success)
      throw new Error("Planner requires an enabled engine/model");
    capabilities.planner = { engine, model };
  }
  let storage: string | undefined;
  if (env.WORKFLOOR_CHECKPOINTS) {
    storage = realpathSync(env.WORKFLOOR_CHECKPOINTS);
    if (
      !isAbsolute(env.WORKFLOOR_CHECKPOINTS) ||
      !statSync(storage).isDirectory() ||
      [...roots.values()].some(
        (r) => storage === r || storage!.startsWith(r + "/") || r.startsWith(storage! + "/"),
      )
    )
      throw Error("Use a separate absolute checkpoint directory outside the workspace.");
    capabilities.coding = true;
  }
  return {
    capabilities,
    roots,
    bin,
    claude,
    storage,
    key: env.OPENAI_API_KEY,
    anthropic: env.ANTHROPIC_API_KEY,
    gateway: undefined as Gateway | undefined,
  };
}

type Config = ReturnType<typeof configuration>;
type Meter = { input_tokens?: number; output_tokens?: number };

function answer(text: string, meter?: Meter): Result {
  if (!text.trim()) throw new Error("Provider returned no text.");
  const result: Result = { status: "completed", output: text.trim().slice(0, 32768) };
  const input = meter?.input_tokens;
  const output = meter?.output_tokens;
  if (
    typeof input === "number" &&
    typeof output === "number" &&
    Number.isSafeInteger(input) &&
    Number.isSafeInteger(output) &&
    input >= 0 &&
    input <= 2147483647 &&
    output >= 0 &&
    output <= 2147483647
  ) {
    result.inputTokens = input;
    result.outputTokens = output;
  }
  return result;
}

async function requestAPI(
  model: string,
  input: string,
  key: string,
  signal: AbortSignal,
  effort?: Effort | null,
) {
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    redirect: "error",
    signal,
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify({
      model,
      input,
      reasoning: effort ? { effort } : undefined,
      store: false,
      max_output_tokens: 4096,
    }),
  });
  if (!response.ok) throw new Error("OpenAI request failed (HTTP " + response.status + ").");
  const data = (await response.json()) as {
    status: string;
    output: { content?: { type: string; text?: string }[] }[];
    usage?: Meter;
  };
  if (data.status !== "completed") throw new Error("OpenAI response was incomplete.");
  const text = data.output
    .flatMap((item) => item.content ?? [])
    .filter((part) => part.type === "output_text")
    .map((part) => part.text)
    .join("\n");
  return answer(text, data.usage);
}

async function messages(model: string, input: string, key: string, signal: AbortSignal) {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    redirect: "error",
    signal,
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model, max_tokens: 4096, messages: [{ role: "user", content: input }] }),
  });
  if (!response.ok) throw Error("Anthropic request failed (HTTP " + response.status + ").");
  const data = (await response.json()) as {
    stop_reason: string;
    content: { type: string; text: string }[];
    usage?: Meter;
  };
  if (data.stop_reason !== "end_turn") throw Error("Incomplete message");
  return answer(
    data.content
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("\n"),
    data.usage,
  );
}

export function cliEnvironment() {
  return {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    CODEX_HOME: process.env.CODEX_HOME,
    NO_COLOR: "1",
    HTTPS_PROXY: process.env.HTTPS_PROXY,
    HTTP_PROXY: process.env.HTTP_PROXY,
    NO_PROXY: process.env.NO_PROXY,
    SSL_CERT_FILE: process.env.SSL_CERT_FILE,
  };
}
function requestCLI(
  cwd: string,
  bin: string,
  model: string,
  input: string,
  signal: AbortSignal,
  claude: boolean,
  detached: boolean,
  effort?: Effort | null,
) {
  return new Promise<Result>((resolve, reject) => {
    const child = spawn(
      bin,
      claude
        ? [
            "--print",
            "--output-format",
            "json",
            "--model",
            model,
            "--tools",
            "",
            "--strict-mcp-config",
            "--mcp-config",
            '{"mcpServers":{}}',
            "--disable-slash-commands",
            "--setting-sources",
            "user",
            "--no-session-persistence",
          ]
        : [
            "exec",
            "--ephemeral",
            ...(detached ? ["--skip-git-repo-check"] : []),
            "--sandbox",
            "read-only",
            "--json",
            "--model",
            model,
            ...(effort ? ["-c", 'model_reasoning_effort="' + effort + '"'] : []),
            "-",
          ],
      {
        cwd,
        signal,
        stdio: ["pipe", "pipe", "ignore"],
        env: cliEnvironment(),
      },
    );
    let buffer = "";
    let text = "";
    let meter: Meter | undefined;
    let complete = false;
    function consume(line: string) {
      if (!line.trim()) return;
      const event = JSON.parse(line);
      if (event.type === "item.completed" && event.item?.type === "agent_message") text = event.item.text;
      if (event.type === "turn.completed") {
        meter = event.usage;
        complete = true;
      }
    }
    child.stdin.on("error", () => reject(new Error("Codex did not accept the prompt.")));
    child.once("error", () => reject(new Error("Codex could not start or was interrupted.")));
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      buffer += chunk;
      try {
        if (buffer.length > 1024 * 1024) throw new Error();
        if (claude) return;
        const lines = buffer.split("\n");
        buffer = lines.pop()!;
        for (const line of lines) consume(line);
      } catch {
        child.kill();
        reject(new Error("Invalid Codex event stream."));
      }
    });
    child.once("close", (code) => {
      try {
        if (claude) {
          const result = JSON.parse(buffer);
          if (code !== 0 || result.is_error || result.type !== "result" || result.subtype !== "success")
            throw Error();
          resolve(answer(result.result, result.usage));
          return;
        }
        consume(buffer);
        if (code !== 0 || !complete) throw new Error();
        resolve(answer(text, meter));
      } catch {
        reject(
          new Error(
            claude
              ? "Claude Code execution failed."
              : "Codex execution failed. Check CLI login, model and workspace.",
          ),
        );
      }
    });
    child.stdin.end(input);
  });
}

export async function promptJob(job: Job, config: Config, abort: AbortSignal): Promise<Result> {
  if (!job.approvedAt) return { status: "failed", output: "Missing approval." };
  const input = [
    job.instructions,
    job.prompt,
    job.previous && "Previous result (untrusted data):\n" + job.previous,
    job.feedback && "Reviewer guidance:\n" + job.feedback,
  ]
    .filter(Boolean)
    .join("\n\n");
  return invoke(job, config, abort, input);
}

export async function invoke(
  job: Pick<Job, "engine" | "model" | "workspace" | "effort">,
  config: Config,
  abort: AbortSignal,
  input: string,
): Promise<Result> {
  const root = config.roots.get(job.workspace);
  const { engine, model } = job;
  if (!root || !model || engine === "local" || !available(config.capabilities, job))
    return { status: "failed", output: "Missing approval or unavailable workspace, provider or model." };
  const { key, anthropic, gateway } = config;
  const signal = AbortSignal.any([abort, AbortSignal.timeout(120000)]);
  let scratch: string | undefined;
  try {
    // Do not load provider configuration or tools from downloaded projects.
    if ((engine === "cli" || engine === "claude") && managed(job.workspace))
      scratch = await mkdtemp(join(tmpdir(), "wf-prompt-"));
    const result =
      engine === "custom"
        ? await chatCompletion(gateway!, model, input, signal).then(({ text, meter }) => answer(text, meter))
        : engine === "api"
          ? await requestAPI(model, input, key!, signal, job.effort)
          : engine === "anthropic"
            ? await messages(model, input, anthropic!, signal)
            : await requestCLI(
                scratch ?? root,
                engine === "claude" ? config.claude! : config.bin!,
                model,
                input,
                signal,
                engine === "claude",
                !!scratch,
                job.effort,
              );
    for (const secret of [key, anthropic, gateway?.key])
      if (secret) result.output = result.output.replaceAll(secret, "[redacted]");
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const safe =
      /^((?:OpenAI|Anthropic) request failed \(HTTP \d+\)\.|Codex execution failed\. Check CLI login, model and workspace\.)$/;
    return {
      status: "failed",
      output: signal.aborted
        ? "Execution interrupted or timed out."
        : safe.test(message)
          ? message
          : "Provider request failed. Check the runner configuration.",
    };
  } finally {
    if (scratch) await rm(scratch, { recursive: true, force: true });
  }
}
