import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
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
    await rm(dir, { recursive: true, force: true });
  }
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
