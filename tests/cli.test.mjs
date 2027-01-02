import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cliPath = path.resolve(__dirname, "..", "src", "orchestrator", "cli.mjs");

let tmpDir;

function runCli(args) {
  return execFileSync(process.execPath, [cliPath, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

beforeEach(() => {
  tmpDir = mkdtempSync(path.join(os.tmpdir(), "idgas-cli-test-"));
});

afterEach(() => {
  if (tmpDir) {
    rmSync(tmpDir, { recursive: true, force: true });
    tmpDir = undefined;
  }
});

test("--help prints usage", () => {
  const out = runCli(["--help"]);
  assert.match(out, /Usage: idgas/);
  assert.match(out, /task create/);
  assert.match(out, /events list/);
  assert.match(out, /gc \[--apply\]/);
  assert.match(out, /reap \[--apply\]/);
});

test("task create, list, and show work with --json", () => {
  const createdRaw = runCli([
    "task",
    "create",
    "--root",
    tmpDir,
    "--title",
    "Build CLI",
    "--type",
    "feature",
    "--branch",
    "feat/build-cli",
    "--depends-on",
    "a,b",
    "--write-scope",
    "src/orchestrator/cli.mjs",
    "--json",
  ]);
  const created = JSON.parse(createdRaw);
  assert.ok(created.id);
  assert.equal(created.title, "Build CLI");
  assert.equal(created.state, "pending");

  const listRaw = runCli(["task", "list", "--root", tmpDir, "--json"]);
  const list = JSON.parse(listRaw);
  assert.ok(Array.isArray(list.tasks));
  assert.equal(list.tasks.length, 1);
  assert.equal(list.tasks[0].id, created.id);

  const showRaw = runCli(["task", "show", created.id, "--root", tmpDir, "--json"]);
  const shown = JSON.parse(showRaw);
  assert.equal(shown.id, created.id);
  assert.equal(shown.title, "Build CLI");
});

test("events list returns JSON array", () => {
  const raw = runCli(["events", "list", "--root", tmpDir, "--json"]);
  const data = JSON.parse(raw);
  assert.ok(Array.isArray(data.events));
});

test("drop without --confirm is rejected with exit code 1", () => {
  assert.throws(
    () => runCli(["drop", "some-task", "--root", tmpDir]),
    (err) => err.status === 1 && /--confirm/.test(err.stderr ?? "")
  );
});

test("gc defaults to dry-run", () => {
  const raw = runCli(["gc", "--root", tmpDir, "--json"]);
  const data = JSON.parse(raw);
  assert.ok(data && typeof data === "object");
});

test("reap defaults to dry-run and outputs JSON summary", () => {
  const raw = runCli(["reap", "--root", tmpDir, "--json"]);
  const data = JSON.parse(raw);
  assert.equal(data.dryRun, true);
  assert.ok(Array.isArray(data.inspected));
  assert.ok(Array.isArray(data.staleRecords));
  assert.ok(Array.isArray(data.orphanAlive));
  assert.ok(Array.isArray(data.reaped));
  assert.ok(Array.isArray(data.errors));
});
