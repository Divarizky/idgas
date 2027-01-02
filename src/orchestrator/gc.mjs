import { rm } from "node:fs/promises";
import path from "node:path";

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
