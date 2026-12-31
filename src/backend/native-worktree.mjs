import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import {
  initChannel,
  writeChannelFile,
} from "../orchestrator/channel.mjs";
import { buildValidationFailureMessage } from "../orchestrator/escalation.mjs";
import {
  createTask,
  getTask,
  updateTaskState,
} from "../orchestrator/tasks.mjs";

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
 * Built-in native git worktree backend with integrated task store,
 * ZTP channel files, and fresh-worker escalation.
 * @param {{ cwd?: string, worktreeRoot?: string, channelRoot?: string, storePath?: string }} [opts]
 */
export function createNativeWorktreeBackend(opts = {}) {
  const cwd = opts.cwd ?? process.cwd();
  const worktreeRoot = opts.worktreeRoot ?? path.join(cwd, ".worktrees");
  const channelRoot = opts.channelRoot ?? path.join(cwd, ".idgas", "channels");
  const storePath = opts.storePath ?? path.join(cwd, ".idgas", "tasks.json");

  const runtimeOpts = { cwd, channelRoot, storePath };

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
    channelRoot,
    storePath,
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
      const id = task.id ?? `wt-${Date.now()}`;
      const safePath = resolveSafeWorktreePath(worktreeRoot, id);
      const brief = task.brief ?? task.prompt ?? `# Task ${id}\n`;

      const channel = await initChannel(
        id,
        {
          ...runtimeOpts,
          brief,
          status: "pending\n",
          inbox: "",
          report: "",
        }
      );

      let taskRecord = await getTask(id, runtimeOpts);
      if (!taskRecord) {
        taskRecord = await createTask(
          {
            id,
            title: task.title ?? id,
            metadata: {
              worktreePath: safePath,
              channelDir: channel.dir,
              ...(task.metadata ?? {}),
            },
          },
          runtimeOpts
        );
      }

      return {
        ok: true,
        backend: "native-worktree",
        id,
        mode: "built-in-runtime",
        path: safePath,
        task: taskRecord,
        channel,
      };
    },
    async gate(check = {}) {
      const passed = typeof check.passed === "boolean" ? check.passed : true;
      const result = {
        ok: passed,
        backend: "native-worktree",
        name: check.name ?? "worktree-gate",
        status: passed ? "pass" : "fail",
      };

      if (!passed) {
        const failure = buildValidationFailureMessage({
          taskId: check.taskId ?? check.id ?? "unknown",
          checkName: result.name,
          signature: check.signature ?? "",
          previousSignatures: check.previousSignatures ?? [],
          details: check.details ?? "",
        });
        result.message = failure.message;
        result.escalate = failure.escalate;
        result.count = failure.count;
      }

      return result;
    },
    async handoff(payload = {}) {
      const summary = payload.summary ?? "";
      if (payload.id) {
        await writeChannelFile(
          payload.id,
          "REPORT.md",
          `${summary}\n`,
          runtimeOpts
        );
        await writeChannelFile(payload.id, "STATUS", "completed\n", runtimeOpts);
        const existing = await getTask(payload.id, runtimeOpts);
        if (existing) {
          if (existing.state === "pending") {
            await updateTaskState(payload.id, "running", runtimeOpts);
          }
          if (existing.state === "pending" || existing.state === "running") {
            await updateTaskState(payload.id, "completed", runtimeOpts);
          }
        }
      }
      return {
        ok: true,
        backend: "native-worktree",
        id: payload.id ?? null,
        summary,
      };
    },
    async drop(target = {}) {
      if (target.id) {
        const safePath = resolveSafeWorktreePath(worktreeRoot, target.id);
        const existing = await getTask(target.id, runtimeOpts);
        if (existing && existing.state !== "completed" && existing.state !== "dropped") {
          await updateTaskState(target.id, "dropped", {
            ...runtimeOpts,
            metadata: { dropReason: target.reason ?? null },
          });
        }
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
