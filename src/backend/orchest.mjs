import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/**
 * Thin optional adapter to the `the-orchest` CLI.
 * Fails gracefully when the CLI is not installed on PATH.
 * @param {{ bin?: string, cwd?: string }} [opts]
 */
export function createOrchestBackend(opts = {}) {
  const bin = opts.bin ?? "the-orchest";
  const cwd = opts.cwd ?? process.cwd();

  async function probe() {
    try {
      const { stdout } = await execFileAsync(bin, ["--version"], {
        cwd,
        timeout: 5000,
      });
      return {
        available: true,
        backend: "orchest",
        version: stdout.trim(),
      };
    } catch (err) {
      return {
        available: false,
        backend: "orchest",
        reason:
          err?.code === "ENOENT"
            ? `${bin} CLI not found`
            : err?.message ?? `${bin} unavailable`,
      };
    }
  }

  async function unavailableResult(primitive) {
    const status = await probe();
    if (!status.available) {
      return {
        ok: false,
        backend: "orchest",
        primitive,
        available: false,
        reason: status.reason,
      };
    }
    return null;
  }

  return {
    name: "orchest",
    cwd,
    probe,
    async spawn(task = {}) {
      const blocked = await unavailableResult("spawn");
      if (blocked) return blocked;
      return {
        ok: true,
        backend: "orchest",
        id: task.id ?? `orchest-${Date.now()}`,
        mode: "delegated-cli",
        bin,
        cwd,
      };
    },
    async gate(check = {}) {
      const blocked = await unavailableResult("gate");
      if (blocked) return blocked;
      return {
        ok: true,
        backend: "orchest",
        name: check.name ?? "orchest-gate",
        status: "ready",
      };
    },
    async handoff(payload = {}) {
      const blocked = await unavailableResult("handoff");
      if (blocked) return blocked;
      return {
        ok: true,
        backend: "orchest",
        summary: payload.summary ?? "",
      };
    },
    async drop(target = {}) {
      const blocked = await unavailableResult("drop");
      if (blocked) return blocked;
      return {
        ok: true,
        backend: "orchest",
        id: target.id ?? null,
        dropped: true,
      };
    },
  };
}
