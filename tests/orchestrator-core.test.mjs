import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, existsSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { normalizeBranchName, findWriteScopeConflicts } from "../src/orchestrator/scope.mjs";
import {
  EVENT_REASONS,
  emitEvent,
  listEvents,
  ackEvent,
  steerTask,
  answerDecision,
} from "../src/orchestrator/events.mjs";
import { findStaleTasks, collectGarbage, isProcessAlive, reapOrphanProcesses } from "../src/orchestrator/gc.mjs";
import { getPidFilePath, spawnWorker } from "../src/orchestrator/runner.mjs";
import { createTask, getTask, updateTaskState } from "../src/orchestrator/tasks.mjs";

let tmpDir;

beforeEach(() => {
  tmpDir = mkdtempSync(path.join(os.tmpdir(), "idgas-orch-core-"));
});

afterEach(() => {
  rmSync(tmpDir, { recursive: true, force: true });
});

describe("scope.mjs", () => {
  it("normalizes branch names and strips internal tokens", () => {
    assert.equal(
      normalizeBranchName("feat", "TASK-001 Add Auth Flow (F-1 / REQ-12 AC-3)"),
      "feat/add-auth-flow"
    );
    assert.equal(normalizeBranchName("FIX", "  TASK_42:   "), "fix/work");
    assert.throws(() => normalizeBranchName("", "valid title"));
  });

  it("detects exact and prefix write scope conflicts among active tasks", () => {
    const conflicts = findWriteScopeConflicts([
      { id: "a", state: "running", writeScope: ["src/api", "README.md"] },
      { id: "b", state: "pending", writeScope: ["src/api/users.mjs"] },
      { id: "c", state: "dropped", writeScope: ["src/api/users.mjs"] },
      { id: "d", state: "running", writeScope: ["./README.md"] },
    ]);

    assert.equal(conflicts.length, 2);
    assert.deepEqual(conflicts[0], {
      tasks: ["a", "b"],
      paths: ["src/api", "src/api/users.mjs"],
    });
    assert.deepEqual(conflicts[1], {
      tasks: ["a", "d"],
      paths: ["README.md"],
    });
  });
});

describe("events.mjs", () => {
  it("emits, lists, filters, and acknowledges events", async () => {
    assert.deepEqual(EVENT_REASONS, [
      "ready",
      "failed",
      "validation-failed",
      "needs-decision",
      "stall",
      "dropped",
      "steer",
    ]);

    const ev1 = await emitEvent({
      rootDir: tmpDir,
      taskId: "t1",
      reason: "ready",
      message: "done",
      meta: { ok: true },
    });
    const ev2 = await emitEvent({
      rootDir: tmpDir,
      taskId: "t2",
      reason: "stall",
      message: "no heartbeat",
    });

    assert.equal(ev1.acked, false);
    assert.equal((await listEvents({ rootDir: tmpDir })).length, 2);
    assert.equal((await listEvents({ rootDir: tmpDir, taskId: "t1" })).length, 1);

    const acked = await ackEvent({ rootDir: tmpDir, eventId: ev1.id });
    assert.equal(acked.acked, true);

    const unacked = await listEvents({ rootDir: tmpDir, unacked: true });
    assert.equal(unacked.length, 1);
    assert.equal(unacked[0].id, ev2.id);
  });

  it("steers task and answers decision via INBOX.md + events", async () => {
    const channelDir = path.join(tmpDir, ".idgas", "channels", "t1");
    mkdirSync(channelDir, { recursive: true });

    const steerEv = await steerTask({
      rootDir: tmpDir,
      taskId: "t1",
      message: "focus on tests",
      channelDir,
    });
    assert.equal(steerEv.reason, "steer");

    await assert.rejects(
      () =>
        answerDecision({
          rootDir: tmpDir,
          taskId: "t1",
          answer: "use option A",
          userFacing: "yes",
          channelDir,
        }),
      TypeError
    );

    const decEv = await answerDecision({
      rootDir: tmpDir,
      taskId: "t1",
      answer: "use option A",
      userFacing: true,
      channelDir,
    });
    assert.equal(decEv.meta.userFacing, true);

    const inbox = readFileSync(path.join(channelDir, "INBOX.md"), "utf8");
    assert.match(inbox, /\[steer\] focus on tests/);
    assert.match(inbox, /\[decision\] \(userFacing=true\) use option A/);
  });
});

describe("gc.mjs", () => {
  it("finds stale running tasks", () => {
    const nowMs = Date.parse("2027-01-10T00:00:00Z");
    const stale = findStaleTasks(
      [
        { id: "old", state: "running", lastActivityAt: "2027-01-09T00:00:00Z" },
        { id: "fresh", state: "running", updatedAt: "2027-01-09T23:55:00Z" },
        { id: "done", state: "completed", updatedAt: "2027-01-01T00:00:00Z" },
      ],
      { nowMs, staleAfterMs: 3600000 }
    );
    assert.deepEqual(stale.map((t) => t.id), ["old"]);
  });

  it("collects garbage safely in dryRun and real mode", async () => {
    const nowMs = Date.parse("2027-01-20T00:00:00Z");
    const oldChan = path.join(tmpDir, ".idgas", "channels", "old-task");
    const outsideDir = mkdtempSync(path.join(os.tmpdir(), "idgas-outside-"));
    mkdirSync(oldChan, { recursive: true });

    try {
      const tasks = [
        {
          id: "old-task",
          state: "completed",
          updatedAt: "2027-01-01T00:00:00Z",
          worktreeDir: outsideDir,
        },
        {
          id: "recent-task",
          state: "failed",
          updatedAt: "2027-01-19T00:00:00Z",
        },
      ];

      const dry = await collectGarbage({ rootDir: tmpDir, tasks, dryRun: true, nowMs });
      assert.equal(dry.dryRun, true);
      assert.equal(dry.candidates.length, 1);
      assert.equal(dry.removed.length, 0);
      assert.deepEqual(dry.candidates[0].paths, [oldChan]);
      assert.equal(existsSync(oldChan), true);

      const real = await collectGarbage({ rootDir: tmpDir, tasks, dryRun: false, nowMs });
      assert.equal(real.dryRun, false);
      assert.deepEqual(real.removed, [oldChan]);
      assert.equal(existsSync(oldChan), false);
      assert.equal(existsSync(outsideDir), true);
    } finally {
      rmSync(outsideDir, { recursive: true, force: true });
    }
  });

  it("isProcessAlive handles valid, dead, and invalid PIDs", () => {
    assert.equal(isProcessAlive(process.pid), true);
    assert.equal(isProcessAlive(-1), false);
    assert.equal(isProcessAlive(0), false);
    assert.equal(isProcessAlive(NaN), false);
    assert.equal(isProcessAlive("123"), false);
  });

  it("reapOrphanProcesses classifies and reaps stale_record and orphan_alive", async () => {
    const staleChan = path.join(tmpDir, ".idgas", "channels", "stale-task");
    const aliveChan = path.join(tmpDir, ".idgas", "channels", "alive-task");
    mkdirSync(staleChan, { recursive: true });
    mkdirSync(aliveChan, { recursive: true });

    const stalePidFile = getPidFilePath(staleChan);
    const alivePidFile = getPidFilePath(aliveChan);

    writeFileSync(
      stalePidFile,
      JSON.stringify({ taskId: "stale-task", pid: 11111, channelDir: staleChan })
    );
    writeFileSync(
      alivePidFile,
      JSON.stringify({ taskId: "alive-task", pid: 22222, channelDir: aliveChan })
    );

    await createTask({ id: "alive-task", title: "Alive task" }, { cwd: tmpDir });
    await updateTaskState("alive-task", "running", { cwd: tmpDir });

    const signals = [];
    let alive22222 = true;
    const isAliveFn = (pid) => (pid === 22222 ? alive22222 : false);
    const killFn = (pid, sig) => {
      signals.push({ pid, sig });
      if (sig === "SIGKILL") alive22222 = false;
    };

    const dry = await reapOrphanProcesses({
      rootDir: tmpDir,
      dryRun: true,
      graceMs: 0,
      isAliveFn,
      killFn,
    });
    assert.equal(dry.dryRun, true);
    assert.equal(dry.inspected.length, 2);
    assert.equal(dry.staleRecords.length, 1);
    assert.equal(dry.orphanAlive.length, 1);
    assert.equal(dry.reaped.length, 0);
    assert.equal(signals.length, 0);
    assert.equal(existsSync(stalePidFile), true);
    assert.equal(existsSync(alivePidFile), true);

    const real = await reapOrphanProcesses({
      rootDir: tmpDir,
      dryRun: false,
      graceMs: 0,
      isAliveFn,
      killFn,
    });
    assert.equal(real.dryRun, false);
    assert.equal(real.reaped.length, 2);
    assert.equal(real.errors.length, 0);
    assert.equal(existsSync(stalePidFile), false);
    assert.equal(existsSync(alivePidFile), false);
    assert.deepEqual(signals, [
      { pid: 22222, sig: "SIGTERM" },
      { pid: 22222, sig: "SIGKILL" },
    ]);

    const taskAfter = await getTask("alive-task", { cwd: tmpDir });
    assert.equal(taskAfter.state, "failed");
  });
});

describe("runner.mjs", () => {
  it("writes worker.pid.json on spawn and removes it on exit", async () => {
    const channelDir = path.join(tmpDir, ".idgas", "channels", "pid-test");
    const pidFile = getPidFilePath(channelDir);
    const res = await spawnWorker({
      taskId: "pid-test",
      cwd: tmpDir,
      channelDir,
      command: process.execPath,
      args: [
        "-e",
        `const fs = require("node:fs"); console.log(fs.existsSync(${JSON.stringify(pidFile)}));`,
      ],
    });
    assert.equal(res.exitCode, 0);
    assert.equal(existsSync(pidFile), false);
    const log = readFileSync(res.logPath, "utf8").trim();
    assert.equal(log, "true");
  });
});
