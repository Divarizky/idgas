const INTERNAL_TOKEN_RE = /\b(?:TASK|REQ|AC|F)[-_]?\d+\b/gi;
const INACTIVE_STATES = new Set(["dropped", "completed", "done", "failed"]);

/**
 * Normalize a branch name to "<type>/<clean-slug>" in lowercase kebab-case
 * with internal tracking tokens stripped (e.g. TASK-001, F-1, REQ-1, AC-1).
 * @param {string} type
 * @param {string} titleOrSlug
 * @returns {string}
 */
export function normalizeBranchName(type, titleOrSlug) {
  const cleanType = String(type ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

  if (!cleanType) {
    throw new Error("branch type must be a non-empty string");
  }

  const cleanSlug = String(titleOrSlug ?? "")
    .replace(INTERNAL_TOKEN_RE, " ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

  return `${cleanType}/${cleanSlug || "work"}`;
}

function normalizeScopePath(raw) {
  const normalized = String(raw ?? "")
    .trim()
    .replaceAll("\\", "/")
    .replace(/^\.\//, "")
    .replace(/\/+/g, "/")
    .replace(/\/$/, "");
  return normalized;
}

function pathsOverlap(a, b) {
  if (!a || !b) return false;
  return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
}

function getTaskScope(task) {
  const raw = task?.writeScope ?? task?.scope ?? task?.metadata?.writeScope ?? [];
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizeScopePath).filter(Boolean);
}

/**
 * Detect overlapping write scopes (exact match or parent/child directory prefix)
 * among active tasks.
 * @param {Array<object>} tasks
 * @returns {Array<{ tasks: [string, string], paths: string[] }>}
 */
export function findWriteScopeConflicts(tasks) {
  if (!Array.isArray(tasks)) return [];

  const active = tasks.filter(
    (t) => t && t.id && !INACTIVE_STATES.has(t.state)
  );
  const conflicts = [];

  for (let i = 0; i < active.length; i += 1) {
    const scopeA = getTaskScope(active[i]);
    if (scopeA.length === 0) continue;

    for (let j = i + 1; j < active.length; j += 1) {
      const scopeB = getTaskScope(active[j]);
      if (scopeB.length === 0) continue;

      const overlapping = new Set();
      for (const a of scopeA) {
        for (const b of scopeB) {
          if (pathsOverlap(a, b)) {
            overlapping.add(a);
            overlapping.add(b);
          }
        }
      }

      if (overlapping.size > 0) {
        conflicts.push({
          tasks: [active[i].id, active[j].id],
          paths: [...overlapping].sort(),
        });
      }
    }
  }

  return conflicts;
}
