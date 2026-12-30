import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/**
 * Validate and resolve a worktree path so it stays inside the allowed root.
 * @param {string} baseDir
 * @param {string} targetPath
 * @returns {string}
 */
export function resolveSafeWorktreePath(baseDir, targetPath) {
  if (typeof targetPath !== "string" || targetPath.trim() === "") {
    throw new Error("Worktree path must be a non-empty string");
  }
  const root = path.resolve(baseDir);
  const resolved = path.resolve(root, targetPath);
  const rel = path.relative(root, resolved);
  if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Worktree path "${targetPath}" escapes base directory "${root}"`);
  }
  return resolved;
}

/**
 * Lightweight native git worktree backend using `execFile("git", ...)`.
 * @param {{ cwd?: string, worktreeRoot?: string }} [opts]
 */
export function createNativeWorktreeBackend(opts = {}) {
  const cwd = opts.cwd ?? process.cwd();
  const worktreeRoot = opts.worktreeRoot ?? path.join(cwd, ".worktrees");

  async function git(args) {
    const { stdout, stderr } = await execFileAsync("git", args, {
      cwd,
      timeout: 15000,
    });
    return { stdout: stdout.trim(), stderr: stderr.trim() };
  }

  return {
    name: "native-worktree",
    cwd,
    worktreeRoot,
    async probe() {
      try {
        const { stdout } = await git(["--version"]);
        return { available: true, backend: "native-worktree", version: stdout };
      } catch (err) {
        return {
          available: false,
          backend: "native-worktree",
          reason: err?.message ?? "git unavailable",
        };
      }
    },
    async createWorktree({ name, branch, startPoint = "HEAD" }) {
      const safePath = resolveSafeWorktreePath(worktreeRoot, name);
      const args = ["worktree", "add"];
      if (branch) {
        args.push("-b", branch);
      }
      args.push(safePath, startPoint);
      await git(args);
      return { ok: true, path: safePath, branch: branch ?? null };
    },
    async listWorktrees() {
      const { stdout } = await git(["worktree", "list", "--porcelain"]);
      const entries = [];
      let current = null;
      for (const line of stdout.split(/\r?\n/)) {
        if (line.startsWith("worktree ")) {
          if (current) entries.push(current);
          current = { path: line.slice("worktree ".length) };
        } else if (current && line.startsWith("branch ")) {
          current.branch = line.slice("branch ".length);
        } else if (current && line.startsWith("HEAD ")) {
          current.head = line.slice("HEAD ".length);
        }
      }
      if (current) entries.push(current);
      return entries;
    },
    async removeWorktree({ name, force = false }) {
      const safePath = resolveSafeWorktreePath(worktreeRoot, name);
      const args = ["worktree", "remove"];
      if (force) args.push("--force");
      args.push(safePath);
      await git(args);
      return { ok: true, path: safePath };
    },
    async spawn(task = {}) {
      const name = task.id ?? `wt-${Date.now()}`;
      const safePath = resolveSafeWorktreePath(worktreeRoot, name);
      return {
        ok: true,
        backend: "native-worktree",
        id: name,
        mode: "worktree-stub",
        path: safePath,
        note: "Call createWorktree() to materialize this isolated worktree.",
      };
    },
    async gate(check = {}) {
      const passed = typeof check.passed === "boolean" ? check.passed : true;
      return {
        ok: passed,
        backend: "native-worktree",
        name: check.name ?? "worktree-gate",
        status: passed ? "pass" : "fail",
      };
    },
    async handoff(payload = {}) {
      return {
        ok: true,
        backend: "native-worktree",
        summary: payload.summary ?? "",
      };
    },
    async drop(target = {}) {
      if (target.id) {
        const safePath = resolveSafeWorktreePath(worktreeRoot, target.id);
        return {
          ok: true,
          backend: "native-worktree",
          id: target.id,
          path: safePath,
          dropped: true,
        };
      }
      return {
        ok: true,
        backend: "native-worktree",
        id: null,
        dropped: false,
      };
    },
  };
}
