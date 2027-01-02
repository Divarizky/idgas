import { readFile } from "node:fs/promises";
import path from "node:path";
import { atomicWriteFile, validateTaskId } from "./channel.mjs";

export const TASK_STATES = Object.freeze([
  "pending",
  "running",
  "blocked",
  "done",
  "completed",
  "failed",
  "dropped",
]);

export const STATE_TRANSITIONS = Object.freeze({
  pending: Object.freeze(["running", "blocked", "dropped"]),
  running: Object.freeze(["blocked", "done", "completed", "failed", "dropped"]),
  blocked: Object.freeze(["running", "failed", "dropped"]),
  failed: Object.freeze(["running", "dropped"]),
  done: Object.freeze(["dropped"]),
  completed: Object.freeze([]),
  dropped: Object.freeze([]),
});

function defaultStorePath(opts = {}) {
  if (opts.storePath) return opts.storePath;
  return path.join(opts.cwd ?? process.cwd(), ".idgas", "tasks.json");
}

async function readStore(storePath) {
  try {
    const raw = await readFile(storePath, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && Array.isArray(parsed.tasks)) {
      return parsed;
    }
    return { version: 1, tasks: [] };
  } catch (err) {
    if (err?.code === "ENOENT") {
      return { version: 1, tasks: [] };
    }
    throw err;
  }
}

async function writeStore(storePath, store) {
  await atomicWriteFile(storePath, `${JSON.stringify(store, null, 2)}\n`);
}

/**
 * Create a new task record in the JSON store.
 * @param {{ id: string, title?: string, metadata?: object }} input
 * @param {{ cwd?: string, storePath?: string }} [opts]
 * @returns {Promise<object>}
 */
export async function createTask(input, opts = {}) {
  const id = validateTaskId(input?.id);
  const storePath = defaultStorePath(opts);
  const store = await readStore(storePath);

  if (store.tasks.some((t) => t.id === id)) {
    throw new Error(`Task "${id}" already exists`);
  }

  const now = new Date().toISOString();
  const task = {
    id,
    title: input.title ?? id,
    state: "pending",
    metadata: input.metadata ?? {},
    createdAt: now,
    updatedAt: now,
  };

  store.tasks.push(task);
  await writeStore(storePath, store);
  return task;
}

/**
 * Get a single task record by id.
 * @param {string} taskId
 * @param {{ cwd?: string, storePath?: string }} [opts]
 * @returns {Promise<object | null>}
 */
export async function getTask(taskId, opts = {}) {
  const id = validateTaskId(taskId);
  const storePath = defaultStorePath(opts);
  const store = await readStore(storePath);
  return store.tasks.find((t) => t.id === id) ?? null;
}

/**
 * List tasks in the store, optionally filtered by state.
 * @param {{ cwd?: string, storePath?: string, state?: string }} [opts]
 * @returns {Promise<object[]>}
 */
export async function listTasks(opts = {}) {
  const storePath = defaultStorePath(opts);
  const store = await readStore(storePath);
  if (opts.state) {
    return store.tasks.filter((t) => t.state === opts.state);
  }
  return [...store.tasks];
}

/**
 * Update a task's state after validating the state transition.
 * @param {string} taskId
 * @param {string} nextState
 * @param {{ cwd?: string, storePath?: string, metadata?: object }} [opts]
 * @returns {Promise<object>}
 */
export async function updateTaskState(taskId, nextState, opts = {}) {
  const id = validateTaskId(taskId);
  if (!TASK_STATES.includes(nextState)) {
    throw new Error(
      `Invalid task state "${nextState}". Allowed: ${TASK_STATES.join(", ")}`
    );
  }

  const storePath = defaultStorePath(opts);
  const store = await readStore(storePath);
  const idx = store.tasks.findIndex((t) => t.id === id);
  if (idx === -1) {
    throw new Error(`Task "${id}" not found`);
  }

  const current = store.tasks[idx];
  const allowed = STATE_TRANSITIONS[current.state] ?? [];
  if (!allowed.includes(nextState)) {
    throw new Error(
      `Invalid state transition for task "${id}": ${current.state} -> ${nextState}`
    );
  }

  const updated = {
    ...current,
    state: nextState,
    metadata: opts.metadata
      ? { ...current.metadata, ...opts.metadata }
      : current.metadata,
    updatedAt: new Date().toISOString(),
  };

  store.tasks[idx] = updated;
  await writeStore(storePath, store);
  return updated;
}
