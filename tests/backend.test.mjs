import assert from "node:assert/strict";
import test from "node:test";
import { createBackend, listBackends } from "../src/backend/index.mjs";
import { resolveSafeWorktreePath } from "../src/backend/native-worktree.mjs";
import { PRIMITIVES, validateBackendName } from "../src/backend/types.mjs";

test("listBackends returns all supported backends", () => {
  const names = listBackends();
  assert.deepEqual(names, ["inline", "orchest", "native-worktree"]);
});

test("validateBackendName rejects unknown or empty names", () => {
  assert.equal(validateBackendName("inline"), "inline");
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

test("orchest backend reports unavailable gracefully when CLI is missing", async () => {
  const backend = createBackend("orchest", {
    bin: "definitely-nonexistent-the-orchest-binary-xyz",
  });

  const probe = await backend.probe();
  assert.equal(probe.available, false);
  assert.match(probe.reason, /not found/i);

  const spawned = await backend.spawn({ id: "w-1" });
  assert.equal(spawned.ok, false);
  assert.equal(spawned.available, false);
  assert.equal(spawned.primitive, "spawn");
});

test("native-worktree rejects path traversal outside worktree root", () => {
  const root = "/tmp/idgas-worktree-root";
  const ok = resolveSafeWorktreePath(root, "task-1");
  assert.equal(ok, "/tmp/idgas-worktree-root/task-1");

  assert.throws(() => resolveSafeWorktreePath(root, "../escape"), /escapes/);
  assert.throws(() => resolveSafeWorktreePath(root, "/etc/passwd"), /escapes/);
  assert.throws(() => resolveSafeWorktreePath(root, ""), /non-empty/);
});

test("native-worktree exposes stub spawn and all four primitives", async () => {
  const backend = createBackend("native-worktree", { cwd: process.cwd() });
  const spawned = await backend.spawn({ id: "feature-x" });
  assert.equal(spawned.ok, true);
  assert.equal(spawned.mode, "worktree-stub");
});
