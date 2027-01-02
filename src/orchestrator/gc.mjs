import { readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { getTask, updateTaskState } from "./tasks.mjs";

const DEFAULT_OLDER_THAN_MS = 7 * 86400000;
const DEFAULT_GC_STATES = Object.freeze(["dropped", "failed", "completed"]);

function parseTimestamp(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return NaN;
}

function isSafeInsideRoot(rootDir, targetPath) {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(targetPath);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

/**
 * Find tasks with state "running" whose lastActivityAt/updatedAt is older than staleAfterMs.
 * @param {Array<object>} tasks
 * @param {{ nowMs?: number, staleAfterMs: number }} opts
 * @returns {Array<object>}
 */
export function findStaleTasks(tasks, { nowMs = Date.now(), staleAfterMs } = {}) {
  if (!Array.isArray(tasks)) return [];
  if (typeof staleAfterMs !== "number" || !Number.isFinite(staleAfterMs) || staleAfterMs < 0) {
    throw new Error("staleAfterMs must be a non-negative number");
  }

  return tasks.filter((task) => {
    if (!task || task.state !== "running") return false;
    const ts = parseTimestamp(task.lastActivityAt ?? task.updatedAt ?? task.createdAt);
    if (!Number.isFinite(ts)) return false;
    return nowMs - ts > staleAfterMs;
  });
}

/**
 * Identify and optionally remove old channel/worktree directories for completed/failed/dropped tasks.
 * Only deletes directories when dryRun === false and target paths stay strictly within rootDir.
 * @param {{ rootDir?: string, tasks?: Array<object>, dryRun?: boolean, olderThanMs?: number, states?: string[], nowMs?: number }} [opts]
 * @returns {Promise<{ dryRun: boolean, candidates: Array<{ taskId: string, state: string, paths: string[] }>, removed: string[] }>}
 */
export async function collectGarbage({
  rootDir,
  tasks = [],
  dryRun = true,
  olderThanMs = DEFAULT_OLDER_THAN_MS,
  states = DEFAULT_GC_STATES,
  nowMs = Date.now(),
} = {}) {
  const resolvedRoot = path.resolve(rootDir ?? process.cwd());
  const allowedStates = new Set(states);
  const candidates = [];
  const removed = [];

  for (const task of Array.isArray(tasks) ? tasks : []) {
    if (!task || !task.id || !allowedStates.has(task.state)) continue;
    const ts = parseTimestamp(task.updatedAt ?? task.lastActivityAt ?? task.createdAt);
    if (!Number.isFinite(ts) || nowMs - ts < olderThanMs) continue;

    const rawPaths = [
      path.join(resolvedRoot, ".idgas", "channels", task.id),
      ...(task.channelDir ? [task.channelDir] : []),
      ...(task.worktreeDir ? [task.worktreeDir] : []),
    ];

    const uniqueSafePaths = [
      ...new Set(
        rawPaths
          .map((p) => path.resolve(p))
          .filter((p) => isSafeInsideRoot(resolvedRoot, p))
      ),
    ];

    if (uniqueSafePaths.length > 0) {
      candidates.push({
        taskId: task.id,
        state: task.state,
        paths: uniqueSafePaths,
      });
    }
  }

  if (dryRun === false) {
    for (const candidate of candidates) {
      for (const targetPath of candidate.paths) {
        if (!isSafeInsideRoot(resolvedRoot, targetPath)) continue;
        await rm(targetPath, { recursive: true, force: true });
        removed.push(targetPath);
      }
    }
  }

  return { dryRun, candidates, removed };
}

/**
 * Check whether a process with the given PID is currently alive.
 * @param {number} pid
 * @returns {boolean}
 */
export function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    if (err?.code === "ESRCH") return false;
    if (err?.code === "EPERM") return true;
    return false;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Scan .idgas/channels/<taskId>/worker.pid.json under rootDir for stale or orphan worker processes.
 * @param {{
 *   rootDir?: string,
 *   dryRun?: boolean,
 *   killSignal?: NodeJS.Signals | number,
 *   graceMs?: number,
 *   isAliveFn?: (pid: number) => boolean,
 *   killFn?: (pid: number, signal?: NodeJS.Signals | number) => unknown,
 * }} [opts]
 * @returns {Promise<{
 *   dryRun: boolean,
 *   inspected: Array<{ taskId: string, pid: number, pidFile: string, channelDir: string, status: "stale_record" | "orphan_alive" }>,
 *   staleRecords: Array<{ taskId: string, pid: number, pidFile: string, channelDir: string, status: "stale_record" }>,
 *   orphanAlive: Array<{ taskId: string, pid: number, pidFile: string, channelDir: string, status: "orphan_alive" }>,
 *   reaped: Array<{ taskId: string, pid: number, pidFile: string, status: "stale_record" | "orphan_alive", signalsSent: Array<NodeJS.Signals | number> }>,
 *   errors: Array<{ pidFile: string, error: string }>,
 * }>}
 */
export async function reapOrphanProcesses({
  rootDir,
  dryRun = true,
  killSignal = "SIGTERM",
  graceMs = 1000,
  isAliveFn = isProcessAlive,
  killFn = (pid, sig) => process.kill(pid, sig),
} = {}) {
  const resolvedRoot = path.resolve(rootDir ?? process.cwd());
  const channelsDir = path.join(resolvedRoot, ".idgas", "channels");

  const inspected = [];
  const staleRecords = [];
  const orphanAlive = [];
  const reaped = [];
  const errors = [];

  let entries;
  try {
    entries = await readdir(channelsDir, { withFileTypes: true });
  } catch (err) {
    if (err?.code === "ENOENT") {
      return { dryRun, inspected, staleRecords, orphanAlive, reaped, errors };
    }
    throw err;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const channelDir = path.join(channelsDir, entry.name);
    const pidFile = path.join(channelDir, "worker.pid.json");
    if (!isSafeInsideRoot(resolvedRoot, pidFile)) continue;

    let raw;
    try {
      raw = await readFile(pidFile, "utf8");
    } catch (err) {
      if (err?.code === "ENOENT") continue;
      errors.push({ pidFile, error: err?.message ?? String(err) });
      continue;
    }

    let record;
    try {
      record = JSON.parse(raw);
    } catch (err) {
      errors.push({ pidFile, error: err?.message ?? String(err) });
      continue;
    }

    const taskId = typeof record?.taskId === "string" && record.taskId ? record.taskId : entry.name;
    const pid = record?.pid;
    const alive = isAliveFn(pid);
    const status = alive ? "orphan_alive" : "stale_record";
    const info = {
      taskId,
      pid,
      pidFile,
      channelDir: typeof record?.channelDir === "string" ? record.channelDir : channelDir,
      status,
    };

    inspected.push(info);
    if (alive) {
      orphanAlive.push(info);
    } else {
      staleRecords.push(info);
    }

    if (dryRun === false) {
      const signalsSent = [];
      try {
        if (alive) {
          try {
            killFn(pid, killSignal);
            signalsSent.push(killSignal);
          } catch (err) {
            if (err?.code !== "ESRCH") {
              errors.push({ pidFile, error: err?.message ?? String(err) });
            }
          }

          if (graceMs > 0 && isAliveFn(pid)) {
            await sleep(graceMs);
          }

          if (isAliveFn(pid)) {
            try {
              killFn(pid, "SIGKILL");
              signalsSent.push("SIGKILL");
            } catch (err) {
              if (err?.code !== "ESRCH") {
                errors.push({ pidFile, error: err?.message ?? String(err) });
              }
            }
          }
        }

        await rm(pidFile, { force: true });
        reaped.push({ taskId, pid, pidFile, status, signalsSent });

        try {
          const task = await getTask(taskId, { cwd: resolvedRoot });
          if (task && task.state === "running") {
            await updateTaskState(taskId, "failed", { cwd: resolvedRoot });
          }
        } catch {
          // Task store update is best-effort during reaping
        }
      } catch (err) {
        errors.push({ pidFile, error: err?.message ?? String(err) });
      }
    }
  }

  return { dryRun, inspected, staleRecords, orphanAlive, reaped, errors };
}
