import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, existsSync } from "node:fs";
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
import { findStaleTasks, collectGarbage } from "../src/orchestrator/gc.mjs";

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
});
