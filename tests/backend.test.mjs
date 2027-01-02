import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createBackend, listBackends } from "../src/backend/index.mjs";
import { resolveSafeWorktreePath } from "../src/backend/native-worktree.mjs";
import { PRIMITIVES, validateBackendName } from "../src/backend/types.mjs";
import {
  CHANNEL_FILES,
  initChannel,
  readChannel,
  readChannelFile,
  validateTaskId,
  writeChannelFile,
} from "../src/orchestrator/channel.mjs";
import {
  buildValidationFailureMessage,
  shouldEscalateFreshWorker,
} from "../src/orchestrator/escalation.mjs";
import {
  createTask,
  getTask,
  listTasks,
  updateTaskState,
} from "../src/orchestrator/tasks.mjs";

async function withTempDir(fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "idgas-test-"));
  try {
    await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function withTempGitRepo(fn) {
  await withTempDir(async (dir) => {
    execFileSync("git", ["init", "-b", "main"], { cwd: dir });
    execFileSync("git", ["config", "user.name", "Test User"], { cwd: dir });
    execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: dir });
    execFileSync("git", ["commit", "--allow-empty", "-m", "init"], { cwd: dir });
    await fn(dir);
  });
}

test("listBackends returns built-in backends only", () => {
  const names = listBackends();
  assert.deepEqual(names, ["inline", "native-worktree"]);
});

test("validateBackendName rejects unknown or empty names", () => {
  assert.equal(validateBackendName("inline"), "inline");
  assert.equal(validateBackendName("native-worktree"), "native-worktree");
  assert.throws(() => validateBackendName(""), /Invalid backend name/);
  assert.throws(() => validateBackendName("does-not-exist"), /Unknown backend/);
});

test("inline backend implements all four primitives", async () => {
  const backend = createBackend("inline", { cwd: process.cwd() });
  for (const primitive of PRIMITIVES) {
    assert.equal(typeof backend[primitive], "function");
  }

  const probe = await backend.probe();
  assert.equal(probe.available, true);

  const spawned = await backend.spawn({ id: "t-1", prompt: "check" });
  assert.equal(spawned.ok, true);
  assert.equal(spawned.id, "t-1");

  const passGate = await backend.gate({ name: "lint", passed: true });
  assert.equal(passGate.ok, true);
  assert.equal(passGate.status, "pass");

  const failGate = await backend.gate({ name: "test", passed: false });
  assert.equal(failGate.ok, false);
  assert.equal(failGate.status, "fail");

  const handoff = await backend.handoff({ summary: "done", nextSteps: ["ship"] });
  assert.equal(handoff.ok, true);
  assert.deepEqual(handoff.nextSteps, ["ship"]);

  const dropped = await backend.drop({ id: "t-1", reason: "stale" });
  assert.equal(dropped.ok, true);
  assert.equal(dropped.dropped, true);
});

test("channel init, read, write, and traversal rejection", async () => {
  await withTempDir(async (cwd) => {
    assert.equal(validateTaskId("task-01"), "task-01");
    assert.throws(() => validateTaskId("../escape"), /Invalid taskId/);
    assert.throws(() => validateTaskId("a/b"), /Invalid taskId/);
    assert.throws(() => validateTaskId("a\\b"), /Invalid taskId/);
    assert.throws(() => validateTaskId(""), /non-empty/);

    const ch = await initChannel("task-01", { cwd, brief: "# Brief\n" });
    assert.equal(ch.taskId, "task-01");
    assert.deepEqual(Object.keys(ch.files), CHANNEL_FILES);

    await writeChannelFile("task-01", "STATUS", "running\n", { cwd });
    await writeChannelFile("task-01", "INBOX.md", "ping\n", { cwd });
    await writeChannelFile("task-01", "REPORT.md", "ok\n", { cwd });

    const status = await readChannelFile("task-01", "STATUS", { cwd });
    assert.equal(status, "running\n");

    const all = await readChannel("task-01", { cwd });
    assert.equal(all.content["BRIEF.md"], "# Brief\n");
    assert.equal(all.content["INBOX.md"], "ping\n");
    assert.equal(all.content["REPORT.md"], "ok\n");

    await assert.rejects(
      () => readChannelFile("task-01", "OTHER.txt", { cwd }),
      /Invalid channel file/
    );
  });
});

test("escalation triggers fresh worker and Attack the Premise on >=2x signature", () => {
  const once = shouldEscalateFreshWorker(["ERR_TIMEOUT"]);
  assert.equal(once.escalate, false);
  assert.equal(once.count, 1);

  const twice = shouldEscalateFreshWorker(["ERR_TIMEOUT", "ERR_TIMEOUT"]);
  assert.equal(twice.escalate, true);
  assert.equal(twice.count, 2);
  assert.match(twice.recommendation, /fresh worker/i);

  const msg = buildValidationFailureMessage({
    taskId: "t-9",
    checkName: "unit-tests",
    signature: "ASSERT_EQ",
    previousSignatures: ["ASSERT_EQ"],
    details: "expected 1 got 2",
  });
  assert.equal(msg.escalate, true);
  assert.equal(msg.count, 2);
  assert.match(msg.message, /fresh-worker/i);
  assert.match(msg.message, /Attack the Premise/);
});

test("task store creates, lists, updates, and rejects invalid transitions", async () => {
  await withTempDir(async (cwd) => {
    const created = await createTask({ id: "t-100", title: "Demo" }, { cwd });
    assert.equal(created.state, "pending");

    const fetched = await getTask("t-100", { cwd });
    assert.equal(fetched.title, "Demo");

    const running = await updateTaskState("t-100", "running", { cwd });
    assert.equal(running.state, "running");

    const completed = await updateTaskState("t-100", "completed", { cwd });
    assert.equal(completed.state, "completed");

    await assert.rejects(
      () => updateTaskState("t-100", "running", { cwd }),
      /Invalid state transition/
    );

    const all = await listTasks({ cwd });
    assert.equal(all.length, 1);
    const doneOnly = await listTasks({ cwd, state: "completed" });
    assert.equal(doneOnly.length, 1);
  });
});

test("native-worktree rejects path traversal outside worktree root", () => {
  const root = "/tmp/idgas-worktree-root";
  const ok = resolveSafeWorktreePath(root, "task-1");
  assert.equal(ok, "/tmp/idgas-worktree-root/task-1");

  assert.throws(() => resolveSafeWorktreePath(root, "../escape"), /escapes/);
  assert.throws(() => resolveSafeWorktreePath(root, "/etc/passwd"), /escapes/);
  assert.throws(() => resolveSafeWorktreePath(root, ""), /non-empty/);
});

test("native-worktree spawn creates task record and ZTP channel files", async () => {
  await withTempDir(async (cwd) => {
    const backend = createBackend("native-worktree", { cwd });
    const spawned = await backend.spawn({ id: "feature-x", brief: "# Feature X\n" });
    assert.equal(spawned.ok, true);
    assert.equal(spawned.mode, "built-in-runtime");
    assert.equal(spawned.task.state, "pending");

    const channel = await readChannel("feature-x", { cwd });
    assert.equal(channel.content["BRIEF.md"], "# Feature X\n");
    assert.equal(channel.content.STATUS, "pending\n");
    assert.equal(channel.content["INBOX.md"], "");
    assert.equal(channel.content["REPORT.md"], "");

    const gateFail = await backend.gate({
      id: "feature-x",
      name: "tests",
      passed: false,
      signature: "SIG_FAIL",
      previousSignatures: ["SIG_FAIL"],
    });
    assert.equal(gateFail.ok, false);
    assert.equal(gateFail.escalate, true);

    await backend.handoff({ id: "feature-x", summary: "done" });
    const doneTask = await getTask("feature-x", { cwd });
    assert.equal(doneTask.state, "completed");
  });
});

test("native-worktree spawn executes worker CLI and transitions to done", async () => {
  await withTempGitRepo(async (cwd) => {
    const backend = createBackend("native-worktree", { cwd });
    const statusPath = path.join(cwd, ".idgas", "channels", "worker-ok", "STATUS");
    const script = `const fs = require("node:fs"); console.log("worker-hello"); fs.writeFileSync(${JSON.stringify(statusPath)}, "done\\n", "utf8");`;

    const res = await backend.spawn({
      id: "worker-ok",
      branch: "feat/worker-ok",
      worktree: true,
      brief: "# Worker OK\n",
      command: process.execPath,
      args: ["-e", script],
      timeoutMs: 10000,
    });

    assert.equal(res.ok, true);
    assert.equal(res.worktreeCreated, true);
    assert.equal(res.worker.exitCode, 0);
    assert.equal(res.worker.timedOut, false);
    assert.equal(res.task.state, "done");
    assert.equal(existsSync(res.worker.logPath), true);
    assert.match(readFileSync(res.worker.logPath, "utf8"), /worker-hello/);
  });
});

test("native-worktree gate runs gateCommands and returns GateVerdict pass/fail", async () => {
  await withTempGitRepo(async (cwd) => {
    const backend = createBackend("native-worktree", { cwd });

    const pass = await backend.gate({
      name: "unit-check",
      gateCommands: [[process.execPath, "-e", "process.exit(0)"]],
    });
    assert.equal(pass.gate, "unit-check");
    assert.equal(pass.outcome, "pass");
    assert.equal(pass.block, false);
    assert.equal(pass.ok, true);

    const fail = await backend.gate({
      name: "unit-check",
      taskId: "t-fail",
      gateCommands: [[process.execPath, "-e", "console.error('boom'); process.exit(1)"]],
    });
    assert.equal(fail.gate, "unit-check");
    assert.equal(fail.outcome, "fail");
    assert.equal(fail.block, true);
    assert.equal(fail.ok, false);
    assert.equal(fail.findings.length, 1);
  });
});

test("native-worktree handoff writes and reads HANDOFF.json", async () => {
  await withTempGitRepo(async (cwd) => {
    const backend = createBackend("native-worktree", { cwd });

    const written = await backend.handoff({
      goal: "Ship runtime",
      status: "in_progress",
      branch: "main",
      nextStep: "run tests",
      attempts: 1,
    });
    assert.equal(written.ok, true);
    assert.equal(existsSync(written.file), true);

    const read = await backend.handoff({ mode: "read" });
    assert.equal(read.ok, true);
    assert.equal(read.handoff.goal, "Ship runtime");
    assert.equal(read.handoff.status, "in_progress");
    assert.equal(read.handoff.branch, "main");
    assert.equal(read.handoff.nextStep, "run tests");
    assert.equal(read.handoff.attempts, 1);
  });
});

test("native-worktree drop guards confirm !== true and merges + cleans worktree when true", async () => {
  await withTempGitRepo(async (cwd) => {
    const backend = createBackend("native-worktree", { cwd });

    const spawned = await backend.spawn({
      id: "wt-merge",
      branch: "feat/merge-me",
      worktree: true,
      brief: "# Merge test\n",
    });
    assert.equal(spawned.worktreeCreated, true);

    execFileSync(
      "git",
      ["commit", "--allow-empty", "-m", "worktree commit"],
      { cwd: spawned.path }
    );

    await assert.rejects(
      () => backend.drop({ taskId: "wt-merge", branch: "feat/merge-me", baseBranch: "main" }),
      /confirm: true/
    );

    const dropped = await backend.drop({
      taskId: "wt-merge",
      branch: "feat/merge-me",
      baseBranch: "main",
      confirm: true,
      cleanupWorktree: true,
    });
    assert.equal(dropped.ok, true);
    assert.equal(dropped.merged, true);
    assert.equal(dropped.worktreeRemoved, true);
    assert.equal(existsSync(spawned.path), false);

    const taskAfter = await getTask("wt-merge", { cwd });
    assert.equal(taskAfter.state, "dropped");

    const logOut = execFileSync("git", ["log", "--oneline", "-n", "2"], {
      cwd,
      encoding: "utf8",
    });
    assert.match(logOut, /worktree commit/);
  });
});
