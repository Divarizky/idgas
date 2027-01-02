import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { createVerdict } from "../../skills/scripts/gate-verdict.mjs";
import {
  DEFAULT_HANDOFF_FILE,
  readHandoff,
  writeHandoff,
} from "../../skills/scripts/handoff.mjs";
import {
  initChannel,
  readChannelFile,
  writeChannelFile,
} from "../orchestrator/channel.mjs";
import { buildValidationFailureMessage } from "../orchestrator/escalation.mjs";
import { runGateCommands, spawnWorker } from "../orchestrator/runner.mjs";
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
 * ZTP channel files, worker runner, gate verdicts, handoff persistence,
 * and fresh-worker escalation.
 * @param {{ cwd?: string, worktreeRoot?: string, channelRoot?: string, storePath?: string, handoffPath?: string }} [opts]
 */
export function createNativeWorktreeBackend(opts = {}) {
  const cwd = opts.cwd ?? process.cwd();
  const worktreeRoot = opts.worktreeRoot ?? path.join(cwd, ".worktrees");
  const channelRoot = opts.channelRoot ?? path.join(cwd, ".idgas", "channels");
  const storePath = opts.storePath ?? path.join(cwd, ".idgas", "tasks.json");
  const handoffPath = opts.handoffPath ?? path.join(cwd, DEFAULT_HANDOFF_FILE);

  const runtimeOpts = { cwd, channelRoot, storePath };

  async function git(args, gitCwd = cwd) {
    const { stdout, stderr } = await execFileAsync("git", args, {
      cwd: gitCwd,
      timeout: 15000,
    });
    return { stdout: stdout.trim(), stderr: stderr.trim() };
  }

  async function isGitRepo() {
    try {
      const { stdout } = await git(["rev-parse", "--is-inside-work-tree"]);
      return stdout === "true";
    } catch {
      return false;
    }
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
      const id = task.id ?? task.taskId ?? `wt-${Date.now()}`;
      const safePath = resolveSafeWorktreePath(worktreeRoot, id);
      const brief = task.brief ?? task.prompt ?? `# Task ${id}\n`;
      const wantWorktree = Boolean(task.worktree || task.createWorktree || task.branch);
      const branch = task.branch ?? null;
      let worktreeCreated = false;

      if (wantWorktree && (await isGitRepo())) {
        if (!existsSync(safePath)) {
          const wtArgs = ["worktree", "add"];
          if (branch) wtArgs.push("-b", branch);
          wtArgs.push(safePath, task.startPoint ?? "HEAD");
          await git(wtArgs);
        }
        worktreeCreated = true;
      }

      const channel = await initChannel(id, {
        ...runtimeOpts,
        brief,
        status: "pending\n",
        inbox: "",
        report: "",
      });

      let taskRecord = await getTask(id, runtimeOpts);
      if (!taskRecord) {
        taskRecord = await createTask(
          {
            id,
            title: task.title ?? id,
            metadata: {
              worktreePath: safePath,
              branch,
              channelDir: channel.dir,
              ...(task.metadata ?? {}),
            },
          },
          runtimeOpts
        );
      }

      if (task.command) {
        const workerCwd = worktreeCreated ? safePath : (task.cwd ?? cwd);
        if (taskRecord.state === "pending" || taskRecord.state === "blocked" || taskRecord.state === "failed") {
          taskRecord = await updateTaskState(id, "running", runtimeOpts);
        }
        await writeChannelFile(id, "STATUS", "running\n", runtimeOpts);

        const worker = await spawnWorker({
          taskId: id,
          cwd: workerCwd,
          command: task.command,
          args: task.args ?? [],
          env: task.env,
          channelDir: channel.dir,
          timeoutMs: task.timeoutMs,
        });

        const statusRaw = await readChannelFile(id, "STATUS", runtimeOpts);
        const statusText = statusRaw.trim().toLowerCase();
        const succeeded =
          worker.exitCode === 0 &&
          !worker.timedOut &&
          (statusText === "done" || statusText === "completed");

        const nextState = succeeded ? "done" : "failed";
        taskRecord = await updateTaskState(id, nextState, {
          ...runtimeOpts,
          metadata: {
            exitCode: worker.exitCode,
            timedOut: worker.timedOut,
            signal: worker.signal,
            durationMs: worker.durationMs,
            logPath: worker.logPath,
            workerStatus: statusText,
          },
        });

        return {
          ok: succeeded,
          backend: "native-worktree",
          id,
          mode: "built-in-runtime",
          path: safePath,
          branch,
          worktreeCreated,
          task: taskRecord,
          channel,
          worker,
          status: statusText,
        };
      }

      return {
        ok: true,
        backend: "native-worktree",
        id,
        mode: "built-in-runtime",
        path: safePath,
        branch,
        worktreeCreated,
        task: taskRecord,
        channel,
      };
    },
    async gate(scope = {}) {
      const gateName = scope.name ?? scope.gate ?? "worktree-gate";
      let passed = typeof scope.passed === "boolean" ? scope.passed : true;
      let commandOutcome = null;
      const findings = Array.isArray(scope.findings) ? [...scope.findings] : [];

      if (Array.isArray(scope.gateCommands) && scope.gateCommands.length > 0) {
        commandOutcome = await runGateCommands(scope.gateCommands, {
          cwd: scope.cwd ?? cwd,
          timeoutMs: scope.timeoutMs,
          env: scope.env,
        });
        passed = commandOutcome.ok;
        for (const r of commandOutcome.results) {
          if (!r.ok) {
            findings.push(
              `${r.name} failed (exitCode=${r.exitCode}${r.timedOut ? ", timedOut" : ""})`
            );
          }
        }
      }

      const verdict = createVerdict({
        gate: gateName,
        outcome: passed ? "pass" : "fail",
        block: !passed,
        findings,
        summary: scope.summary ?? (passed ? "Gate passed" : "Gate failed"),
        payload: commandOutcome,
      });

      const result = {
        ...verdict,
        ok: passed,
        backend: "native-worktree",
        name: gateName,
        status: verdict.outcome,
      };

      if (!passed) {
        const failure = buildValidationFailureMessage({
          taskId: scope.taskId ?? scope.id ?? "unknown",
          checkName: gateName,
          signature: scope.signature ?? "",
          previousSignatures: scope.previousSignatures ?? [],
          details: scope.details ?? findings.join("; "),
        });
        result.message = failure.message;
        result.escalate = failure.escalate;
        result.count = failure.count;
      }

      return result;
    },
    async handoff(state = {}) {
      const targetFile = state.file ?? handoffPath;

      if (state.mode === "read") {
        const data = readHandoff(targetFile);
        return {
          ok: true,
          backend: "native-worktree",
          file: targetFile,
          handoff: data,
        };
      }

      const summary = state.summary ?? "";
      const id = state.id ?? state.taskId ?? null;

      if (id) {
        await writeChannelFile(id, "REPORT.md", `${summary}\n`, runtimeOpts);
        await writeChannelFile(id, "STATUS", "completed\n", runtimeOpts);
        const existing = await getTask(id, runtimeOpts);
        if (existing) {
          if (existing.state === "pending") {
            await updateTaskState(id, "running", runtimeOpts);
          }
          if (existing.state === "pending" || existing.state === "running") {
            await updateTaskState(id, "completed", runtimeOpts);
          }
        }
      }

      const handoffData = writeHandoff(targetFile, {
        goal: state.goal ?? (summary || `Task ${id ?? "handoff"}`),
        status: state.status ?? "completed",
        branch: state.branch ?? "HEAD",
        nextStep: state.nextStep ?? "verify",
        lastErrorSignature: state.lastErrorSignature ?? null,
        attempts: state.attempts ?? 0,
        eliminated: state.eliminated ?? [],
      });

      return {
        ok: true,
        backend: "native-worktree",
        id,
        summary,
        file: targetFile,
        handoff: handoffData,
      };
    },
    async drop(target = {}) {
      if (target.confirm !== true) {
        throw new Error(
          "drop() requires explicit confirm: true safety guard"
        );
      }

      const id = target.taskId ?? target.id ?? null;
      const branch = target.branch ?? null;
      const baseBranch = target.baseBranch ?? null;
      const cleanupWorktree = Boolean(target.cleanupWorktree);
      let merged = false;
      let mergeStrategy = null;
      let worktreeRemoved = false;

      if (branch && (await isGitRepo())) {
        if (baseBranch) {
          await git(["checkout", baseBranch]);
        }
        try {
          await git(["merge", "--ff-only", branch]);
          merged = true;
          mergeStrategy = "ff-only";
        } catch {
          await git(["merge", "--no-edit", branch]);
          merged = true;
          mergeStrategy = "merge";
        }
      }

      let safePath = null;
      if (id) {
        safePath = resolveSafeWorktreePath(worktreeRoot, id);
        if (cleanupWorktree && existsSync(safePath) && (await isGitRepo())) {
          await git(["worktree", "remove", "--force", safePath]);
          worktreeRemoved = true;
        }
        const existing = await getTask(id, runtimeOpts);
        if (
          existing &&
          existing.state !== "completed" &&
          existing.state !== "dropped"
        ) {
          await updateTaskState(id, "dropped", {
            ...runtimeOpts,
            metadata: { dropReason: target.reason ?? null },
          });
        }
      }

      return {
        ok: true,
        backend: "native-worktree",
        id,
        path: safePath,
        branch,
        merged,
        mergeStrategy,
        worktreeRemoved,
        dropped: true,
      };
    },
  };
}
