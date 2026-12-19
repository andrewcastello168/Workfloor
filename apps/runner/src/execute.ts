import { spawn } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { type Kind } from "@workfloor/shared";

const excluded = new Set(["node_modules", "dist", "coverage", "test-results", "playwright-report"]);
const maxOutput = 32_768;

async function sources(root: string, signal: AbortSignal, relative = ""): Promise<string[]> {
  signal.throwIfAborted();
  const list: string[] = [];
  for (const item of await readdir(path.join(root, relative), { withFileTypes: true })) {
    if (item.name.startsWith(".") || excluded.has(item.name)) continue;
    const filename = path.join(relative, item.name);
    if (item.isDirectory()) list.push(...(await sources(root, signal, filename)));
    else if (item.isFile() && /\.(tsx?|jsx?|css|mjs)$/.test(item.name)) list.push(filename);
  }
  return list;
}

// Only local executables and fixed arguments. No shell or user-provided command line.
function command(signal: AbortSignal, cwd: string, executable: string, args: string[]) {
  return new Promise<string>((resolve, reject) => {
    const child = spawn(executable, args, {
      cwd,
      signal,
      timeout: 120_000,
      stdio: ["ignore", "pipe", "pipe"],
      env: { PATH: process.env.PATH, CI: "true", NO_COLOR: "1" },
    });
    let text = "";
    function append(chunk: string) {
      text = (text + chunk).slice(-maxOutput);
    }
    child.stdout.setEncoding("utf8").on("data", append);
    child.stderr.setEncoding("utf8").on("data", append);
    child.once("error", reject);
    child.once("close", (code, signal) => {
      if (code === 0) resolve(text.trim());
      else reject(new Error(text.trim() || "Command stopped: " + (signal ?? code)));
    });
  });
}

const workspaces = ["packages/shared", "packages/database", "apps/runner", "apps/api", "apps/web"];

async function run(root: string, kind: Kind, signal: AbortSignal): Promise<string> {
  switch (kind) {
    case "types": {
      const results = [];
      for (const project of workspaces) {
        await command(signal, root, process.execPath, [
          "node_modules/typescript/bin/tsc",
          "-p",
          project,
          "--noEmit",
        ]);
        results.push("✓ " + project);
      }
      return "TypeScript checks passed.\n\n" + results.join("\n");
    }
    case "tests":
      return command(signal, root, process.execPath, [
        "--import",
        "tsx",
        "--test",
        "packages/shared/test/*.test.ts",
        "apps/runner/test/*.test.ts",
      ]);
    case "git":
      return await command(signal, root, "git", ["--no-optional-locks", "status", "--short", "--branch"]);
    case "dependencies": {
      const list = [];
      for (const workspace of workspaces) {
        const file = await readFile(path.join(root, workspace, "package.json"), "utf8");
        const manifest = JSON.parse(file);
        list.push(
          [
            manifest.name,
            ...Object.entries(manifest.dependencies).map(([name, version]) => "  " + name + "  " + version),
          ].join("\n"),
        );
      }
      return list.join("\n\n");
    }
    case "overview": {
      const files = await sources(root, signal);
      const summary = workspaces.map(
        (workspace) =>
          workspace + "  " + files.filter((file) => file.startsWith(workspace + path.sep)).length,
      );
      return [files.length + (files.length === 1 ? " source file" : " source files"), "", ...summary].join(
        "\n",
      );
    }
    case "todos": {
      const matches: string[] = [];
      for (const file of await sources(root, signal)) {
        const source = await readFile(path.join(root, file), { encoding: "utf8", signal });
        source.split("\n").forEach((line, index) => {
          if (/^\s*(?:\/\/|\/\*+|\*)\s*(TODO|FIXME)\b/.test(line))
            matches.push(file + ":" + (index + 1) + " " + line.trim());
        });
      }
      return matches.join("\n") || "No TODO or FIXME comments found.";
    }
  }
}

export async function execute(root: string, kind: Kind, signal: AbortSignal = new AbortController().signal) {
  try {
    const output = await run(root, kind, signal);
    return { status: "completed" as const, output: output.slice(0, maxOutput) };
  } catch (error) {
    return { status: "failed" as const, output: String(error).slice(0, maxOutput) };
  }
}
