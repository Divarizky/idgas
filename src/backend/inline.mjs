/**
 * Default single-session backend. Executes all four primitives in-process
 * with no external CLI or git worktree dependency.
 * @param {{ cwd?: string }} [opts]
 */
export function createInlineBackend(opts = {}) {
  const cwd = opts.cwd ?? process.cwd();

  return {
    name: "inline",
    cwd,
    async probe() {
      return { available: true, backend: "inline" };
    },
    async spawn(task = {}) {
      const id = task.id ?? `inline-${Date.now()}`;
      return {
        ok: true,
        backend: "inline",
        id,
        mode: "in-session",
        cwd,
        prompt: task.prompt ?? "",
      };
    },
    async gate(check = {}) {
      const passed = typeof check.passed === "boolean" ? check.passed : true;
      return {
        ok: passed,
        backend: "inline",
        name: check.name ?? "default-gate",
        status: passed ? "pass" : "fail",
        reason: check.reason ?? (passed ? "passed" : "failed"),
      };
    },
    async handoff(payload = {}) {
      return {
        ok: true,
        backend: "inline",
        summary: payload.summary ?? "",
        nextSteps: Array.isArray(payload.nextSteps) ? payload.nextSteps : [],
        artifacts: Array.isArray(payload.artifacts) ? payload.artifacts : [],
      };
    },
    async drop(target = {}) {
      return {
        ok: true,
        backend: "inline",
        id: target.id ?? null,
        dropped: true,
        reason: target.reason ?? "dropped in session",
      };
    },
  };
}
