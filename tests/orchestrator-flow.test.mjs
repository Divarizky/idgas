import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  detectDependencyCycles,
  resolveReadyBatch,
  runScheduledBatch,
} from "../src/orchestrator/scheduler.mjs";
import {
  runWithEscalation,
  shouldSkipGate,
} from "../src/orchestrator/lifecycle.mjs";

describe("scheduler", () => {
  it("detects dependency cycles and returns empty array for valid DAG", () => {
    const validDag = [
      { id: "a", status: "queued", dependsOn: [] },
      { id: "b", status: "queued", dependsOn: ["a"] },
      { id: "c", status: "queued", dependsOn: ["b"] },
    ];
    assert.deepEqual(detectDependencyCycles(validDag), []);

    const cyclic = [
      { id: "a", status: "queued", dependsOn: ["c"] },
      { id: "b", status: "queued", dependsOn: ["a"] },
      { id: "c", status: "queued", dependsOn: ["b"] },
    ];
    const cycles = detectDependencyCycles(cyclic);
    assert.ok(cycles.length >= 1);
    assert.throws(() => resolveReadyBatch(cyclic), /Dependency cycle detected/);
  });

  it("orders waves according to DAG dependencies and marks blocked tasks", async () => {
    const order = [];
    const tasks = [
      { id: "a", status: "queued", dependsOn: [] },
      { id: "b", status: "queued", dependsOn: ["a"] },
      { id: "c", status: "queued", dependsOn: ["a"] },
      { id: "d", status: "queued", dependsOn: ["b", "c"] },
      { id: "e", status: "dropped", dependsOn: [] },
      { id: "f", status: "queued", dependsOn: ["e"] },
    ];

    const readyWave1 = resolveReadyBatch(tasks, 3);
    assert.deepEqual(
      readyWave1.map((t) => t.id),
      ["a", "f"]
    );

    const result = await runScheduledBatch({
      tasks,
      maxConcurrentWorkers: 3,
      runTask: async (task) => {
        order.push(task.id);
        return { ok: true };
      },
    });

    assert.equal(result.failed.length, 0);
    assert.equal(result.blocked.length, 0);
    assert.equal(result.completed.length, 5);
    assert.ok(order.indexOf("a") < order.indexOf("b"));
    assert.ok(order.indexOf("a") < order.indexOf("c"));
    assert.ok(order.indexOf("b") < order.indexOf("d"));
    assert.ok(order.indexOf("c") < order.indexOf("d"));
  });

  it("enforces maxConcurrentWorkers cap", async () => {
    let inFlight = 0;
    let peak = 0;
    const tasks = [
      { id: "t1", status: "queued", dependsOn: [] },
      { id: "t2", status: "queued", dependsOn: [] },
      { id: "t3", status: "queued", dependsOn: [] },
      { id: "t4", status: "queued", dependsOn: [] },
    ];

    const result = await runScheduledBatch({
      tasks,
      maxConcurrentWorkers: 2,
      runTask: async () => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await new Promise((r) => setTimeout(r, 15));
        inFlight -= 1;
        return { ok: true };
      },
    });

    assert.equal(peak, 2);
    assert.equal(result.completed.length, 4);
    assert.equal(result.failed.length, 0);
  });
});

describe("lifecycle", () => {
  it("evaluates shouldSkipGate strictly", () => {
    assert.equal(
      shouldSkipGate({
        validatedHead: "abc123",
        currentHead: "abc123",
        validatedBaseHead: "base1",
        currentBaseHead: "base1",
      }),
      true
    );

    assert.equal(
      shouldSkipGate({
        validatedHead: "abc123",
        currentHead: "def456",
        validatedBaseHead: "base1",
        currentBaseHead: "base1",
      }),
      false
    );

    assert.equal(
      shouldSkipGate({
        validatedHead: "abc123",
        currentHead: "abc123",
        validatedBaseHead: "base1",
        currentBaseHead: "base2",
      }),
      false
    );

    assert.equal(
      shouldSkipGate({
        validatedHead: "",
        currentHead: "",
        validatedBaseHead: "base1",
        currentBaseHead: "base1",
      }),
      false
    );
  });

  it("escalates to fresh worker and writes HANDOFF.json on duplicate error signature", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "idgas-lifecycle-"));
    const handoffPath = path.join(dir, "HANDOFF.json");

    try {
      const outcome = await runWithEscalation({
        task: { id: "task-dup", title: "Fix flaky gate", branch: "main" },
        maxRetries: 3,
        handoffPath,
        runAttempt: async () => ({ changed: true }),
        runGate: async () => ({
          ok: false,
          signature: "ERR_ASSERTION: expected 1 to equal 2",
          checkName: "unit-tests",
        }),
      });

      assert.equal(outcome.ok, false);
      assert.equal(outcome.attempts, 2);
      assert.equal(outcome.escalated, true);
      assert.equal(outcome.freshWorkerRecommended, true);
      assert.match(outcome.message, /Attack the Premise/);

      const saved = JSON.parse(readFileSync(handoffPath, "utf8"));
      assert.equal(saved.status, "escalated");
      assert.equal(saved.attempts, 2);
      assert.equal(saved.lastErrorSignature, "ERR_ASSERTION: expected 1 to equal 2");
      assert.ok(Array.isArray(saved.eliminated));
      assert.ok(saved.eliminated.length >= 1);
      assert.ok(saved.eliminated[0].hypothesis.length > 0);
      assert.ok(saved.eliminated[0].evidence.length > 0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
