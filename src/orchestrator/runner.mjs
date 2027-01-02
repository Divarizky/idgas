import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { atomicWriteFile, validateTaskId } from "./channel.mjs";

const DEFAULT_TIMEOUT_MS = 60_000;
const KILL_GRACE_MS = 2_000;

/**
 * Return the path to the worker PID record file inside a channel directory.
 * @param {string} channelDir
 * @returns {string}
 */
export function getPidFilePath(channelDir) {
  return path.join(path.resolve(channelDir), "worker.pid.json");
}

/**
 * Safely split a command string into executable + args without invoking a shell.
 * Supports single and double quotes.
 * @param {string} input
 * @returns {string[]}
 */
export function parseCommandString(input) {
  if (typeof input !== "string" || input.trim() === "") {
    throw new Error("Command string must be non-empty");
  }
  const tokens = [];
  let current = "";
  let quote = null;
  let escaping = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (escaping) {
      current += ch;
      escaping = false;
      continue;
    }
    if (ch === "\\" && quote !== "'") {
      escaping = true;
      continue;
    }
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = "";
      }
      continue;
    }
    current += ch;
  }

  if (quote) {
    throw new Error(`Unterminated quote in command string: ${input}`);
  }
  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

/**
 * Normalize a command specification into { name, command, args, timeoutMs }.
 * @param {string | string[] | { command: string, args?: string[], name?: string, timeoutMs?: number }} spec
 * @param {number} defaultTimeoutMs
 */
function normalizeCommandSpec(spec, defaultTimeoutMs) {
  if (typeof spec === "string") {
    const [command, ...args] = parseCommandString(spec);
    return { name: spec, command, args, timeoutMs: defaultTimeoutMs };
  }
  if (Array.isArray(spec)) {
    if (spec.length === 0 || typeof spec[0] !== "string" || !spec[0].trim()) {
      throw new Error("Command array must start with a non-empty executable name");
    }
    const [command, ...args] = spec.map((part) => String(part));
    return { name: [command, ...args].join(" "), command, args, timeoutMs: defaultTimeoutMs };
  }
  if (spec && typeof spec === "object" && typeof spec.command === "string" && spec.command.trim()) {
    const args = Array.isArray(spec.args) ? spec.args.map((part) => String(part)) : [];
    const name = spec.name ?? [spec.command, ...args].join(" ");
    const timeoutMs =
      typeof spec.timeoutMs === "number" && spec.timeoutMs > 0 ? spec.timeoutMs : defaultTimeoutMs;
    return { name, command: spec.command, args, timeoutMs };
  }
  throw new Error("Invalid gate command specification");
}

/**
 * Spawn a worker process without a shell, capturing stdout/stderr into worker.log.
 * @param {{
 *   taskId: string,
 *   cwd?: string,
 *   command: string,
 *   args?: string[],
 *   env?: NodeJS.ProcessEnv,
 *   channelDir?: string,
 *   timeoutMs?: number,
 * }} opts
 * @returns {Promise<{ exitCode: number | null, timedOut: boolean, signal: string | null, durationMs: number, logPath: string }>}
 */
export async function spawnWorker({
  taskId,
  cwd = process.cwd(),
  command,
  args = [],
  env,
  channelDir,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  const safeId = validateTaskId(taskId);
  if (typeof command !== "string" || command.trim() === "") {
    throw new Error("Worker command must be a non-empty string");
  }

  const resolvedChannelDir = channelDir
    ? path.resolve(channelDir)
    : path.join(path.resolve(cwd), ".idgas", "channels", safeId);
  await mkdir(resolvedChannelDir, { recursive: true });
  const logPath = path.join(resolvedChannelDir, "worker.log");
  const pidFilePath = getPidFilePath(resolvedChannelDir);

  const logStream = createWriteStream(logPath, { flags: "a", encoding: "utf8" });
  const startedAt = Date.now();
  const startedAtIso = new Date(startedAt).toISOString();

  return new Promise((resolve) => {
    let timedOut = false;
    let settled = false;
    let killTimer = null;

    const child = spawn(command, args.map((a) => String(a)), {
      cwd,
      env: env ? { ...process.env, ...env } : process.env,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const pidWritePromise =
      typeof child.pid === "number" && child.pid > 0
        ? atomicWriteFile(
            pidFilePath,
            `${JSON.stringify(
              {
                taskId: safeId,
                pid: child.pid,
                command,
                cwd: path.resolve(cwd),
                startedAt: startedAtIso,
                channelDir: resolvedChannelDir,
              },
              null,
              2
            )}\n`
          ).catch(() => {})
        : Promise.resolve();

    const timeoutTimer =
      typeof timeoutMs === "number" && timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            if (!child.killed) {
              child.kill("SIGTERM");
              killTimer = setTimeout(() => {
                if (!child.killed) {
                  child.kill("SIGKILL");
                }
              }, KILL_GRACE_MS);
            }
          }, timeoutMs)
        : null;

    function finish(exitCode, signal) {
      if (settled) return;
      settled = true;
      if (timeoutTimer) clearTimeout(timeoutTimer);
      if (killTimer) clearTimeout(killTimer);
      const durationMs = Date.now() - startedAt;
      pidWritePromise
        .then(() => rm(pidFilePath, { force: true }).catch(() => {}))
        .finally(() => {
          logStream.end(() => {
            resolve({
              exitCode,
              timedOut,
              signal: signal ?? null,
              durationMs,
              logPath,
            });
          });
        });
    }

    child.stdout?.on("data", (chunk) => {
      logStream.write(chunk);
    });
    child.stderr?.on("data", (chunk) => {
      logStream.write(chunk);
    });

    child.on("error", (err) => {
      logStream.write(`[spawn error] ${err?.message ?? String(err)}\n`);
      finish(null, null);
    });

    child.on("close", (code, signal) => {
      finish(code, signal);
    });
  });
}

/**
 * Execute an array of gate commands sequentially without a shell.
 * @param {Array<string | string[] | { command: string, args?: string[], name?: string, timeoutMs?: number }>} commands
 * @param {{ cwd?: string, timeoutMs?: number, env?: NodeJS.ProcessEnv }} [opts]
 * @returns {Promise<{ ok: boolean, results: Array<{ name: string, command: string, args: string[], ok: boolean, exitCode: number | null, timedOut: boolean, signal: string | null, durationMs: number, stdout: string, stderr: string }> }>}
 */
export async function runGateCommands(commands = [], opts = {}) {
  const cwd = opts.cwd ?? process.cwd();
  const defaultTimeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const results = [];

  for (const spec of commands) {
    const { name, command, args, timeoutMs } = normalizeCommandSpec(spec, defaultTimeoutMs);
    const startedAt = Date.now();

    const item = await new Promise((resolve) => {
      let timedOut = false;
      let settled = false;
      let killTimer = null;
      let stdout = "";
      let stderr = "";

      const child = spawn(command, args, {
        cwd,
        env: opts.env ? { ...process.env, ...opts.env } : process.env,
        shell: false,
        stdio: ["ignore", "pipe", "pipe"],
      });

      const timeoutTimer =
        typeof timeoutMs === "number" && timeoutMs > 0
          ? setTimeout(() => {
              timedOut = true;
              if (!child.killed) {
                child.kill("SIGTERM");
                killTimer = setTimeout(() => {
                  if (!child.killed) {
                    child.kill("SIGKILL");
                  }
                }, KILL_GRACE_MS);
              }
            }, timeoutMs)
          : null;

      function finish(exitCode, signal) {
        if (settled) return;
        settled = true;
        if (timeoutTimer) clearTimeout(timeoutTimer);
        if (killTimer) clearTimeout(killTimer);
        resolve({
          name,
          command,
          args,
          ok: exitCode === 0 && !timedOut,
          exitCode,
          timedOut,
          signal: signal ?? null,
          durationMs: Date.now() - startedAt,
          stdout,
          stderr,
        });
      }

      child.stdout?.on("data", (chunk) => {
        stdout += chunk.toString("utf8");
      });
      child.stderr?.on("data", (chunk) => {
        stderr += chunk.toString("utf8");
      });

      child.on("error", (err) => {
        stderr += err?.message ?? String(err);
        finish(null, null);
      });

      child.on("close", (code, signal) => {
        finish(code, signal);
      });
    });

    results.push(item);
  }

  return {
    ok: results.every((r) => r.ok),
    results,
  };
}
