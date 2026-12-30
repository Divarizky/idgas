export const BACKEND_NAMES = Object.freeze([
  "inline",
  "orchest",
  "native-worktree",
]);

export const PRIMITIVES = Object.freeze([
  "spawn",
  "gate",
  "handoff",
  "drop",
]);

/**
 * Validate a requested backend identifier.
 * @param {unknown} name
 * @returns {"inline" | "orchest" | "native-worktree"}
 */
export function validateBackendName(name) {
  if (typeof name !== "string" || name.trim() === "") {
    throw new Error(
      `Invalid backend name: expected one of ${BACKEND_NAMES.join(", ")}`
    );
  }
  const normalized = name.trim();
  if (!BACKEND_NAMES.includes(normalized)) {
    throw new Error(
      `Unknown backend "${normalized}". Supported: ${BACKEND_NAMES.join(", ")}`
    );
  }
  return normalized;
}

/**
 * Assert that a backend object implements all four IDGAS primitives.
 * @param {object} backend
 * @returns {object}
 */
export function assertBackendContract(backend) {
  if (!backend || typeof backend !== "object") {
    throw new TypeError("Backend instance must be an object");
  }
  for (const fn of PRIMITIVES) {
    if (typeof backend[fn] !== "function") {
      throw new TypeError(`Backend "${backend.name ?? "unknown"}" missing primitive "${fn}"`);
    }
  }
  return backend;
}
