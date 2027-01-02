const SATISFIED_STATUSES = new Set(["done", "completed", "dropped"]);

function getTaskStatus(task) {
  return task?.status ?? task?.state;
}

/**
 * Detect dependency cycles in a list of tasks using DFS.
 * Returns an array of cycles (each an array of task IDs); empty array if DAG is valid.
 * @param {Array<{ id: string, dependsOn?: string[] }>} tasks
 * @returns {string[][]}
 */
export function detectDependencyCycles(tasks = []) {
  const byId = new Map();
  for (const task of tasks) {
    if (task?.id) {
      byId.set(task.id, task);
    }
  }

  const color = new Map(); // 0/undefined = unvisited, 1 = visiting, 2 = done
  const stack = [];
  const cycles = [];

  function dfs(id) {
    color.set(id, 1);
    stack.push(id);

    const task = byId.get(id);
    const deps = Array.isArray(task?.dependsOn) ? task.dependsOn : [];
    for (const dep of deps) {
      if (!byId.has(dep)) continue;
      const state = color.get(dep) ?? 0;
      if (state === 1) {
        const startIdx = stack.indexOf(dep);
        cycles.push([...stack.slice(startIdx), dep]);
      } else if (state === 0) {
        dfs(dep);
      }
    }

    stack.pop();
    color.set(id, 2);
  }

  for (const id of byId.keys()) {
    if ((color.get(id) ?? 0) === 0) {
      dfs(id);
    }
  }

  return cycles;
}

/**
 * Select up to maxConcurrentWorkers queued tasks whose dependencies are all satisfied
 * (status is 'done', 'completed', or 'dropped'). Throws if a dependency cycle exists.
 * @param {Array<{ id: string, status?: string, state?: string, dependsOn?: string[] }>} tasks
 * @param {number} [maxConcurrentWorkers=4]
 * @returns {Array<object>}
 */
export function resolveReadyBatch(tasks = [], maxConcurrentWorkers = 4) {
  const cycles = detectDependencyCycles(tasks);
  if (cycles.length > 0) {
    const formatted = cycles.map((c) => c.join(" -> ")).join("; ");
    throw new Error(`Dependency cycle detected: ${formatted}`);
  }

  if (maxConcurrentWorkers <= 0) {
    return [];
  }

  const statusById = new Map();
  for (const task of tasks) {
    if (task?.id) {
      statusById.set(task.id, getTaskStatus(task));
    }
  }

  const ready = [];
  for (const task of tasks) {
    if (ready.length >= maxConcurrentWorkers) break;
    if (getTaskStatus(task) !== "queued") continue;

    const deps = Array.isArray(task.dependsOn) ? task.dependsOn : [];
    const depsSatisfied = deps.every((dep) =>
      SATISFIED_STATUSES.has(statusById.get(dep))
    );
    if (depsSatisfied) {
      ready.push(task);
    }
  }

  return ready;
}

/**
 * Run tasks in parallel waves honoring dependsOn and maxConcurrentWorkers.
 * @param {{ tasks: Array<object>, maxConcurrentWorkers?: number, runTask: (task: object) => Promise<any> }} options
 * @returns {Promise<{ completed: object[], failed: object[], blocked: object[] }>}
 */
export async function runScheduledBatch({
  tasks = [],
  maxConcurrentWorkers = 4,
  runTask,
}) {
  if (typeof runTask !== "function") {
    throw new Error("runTask must be a function");
  }

  const working = tasks.map((task) => ({
    ...task,
    dependsOn: Array.isArray(task.dependsOn) ? [...task.dependsOn] : [],
  }));

  const completed = [];
  const failed = [];

  while (true) {
    const ready = resolveReadyBatch(working, maxConcurrentWorkers);
    if (ready.length === 0) break;

    const results = await Promise.allSettled(
      ready.map((task) => Promise.resolve().then(() => runTask(task)))
    );

    for (let i = 0; i < ready.length; i += 1) {
      const task = ready[i];
      const settled = results[i];

      if (settled.status === "fulfilled" && settled.value?.ok !== false) {
        task.status = "completed";
        completed.push({ ...task, result: settled.value });
      } else {
        const error =
          settled.status === "rejected"
            ? settled.reason
            : settled.value?.error ?? new Error("Task failed");
        task.status = "failed";
        failed.push({ ...task, error });
      }
    }
  }

  const blocked = working
    .filter((task) => getTaskStatus(task) === "queued")
    .map((task) => ({ ...task, status: "blocked" }));

  return { completed, failed, blocked };
}
