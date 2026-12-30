#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

const IGNORE_DIRS = new Set([".git", "node_modules", ".worktrees"]);

function walkByExt(dir, ext, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkByExt(full, ext, out);
    } else if (path.extname(entry.name) === ext) {
      out.push(full);
    }
  }
  return out;
}

function validateJsonFiles() {
  const candidates = [];
  for (const rootJson of ["plugin.json", "package.json"]) {
    const full = path.join(repoRoot, rootJson);
    if (fs.existsSync(full)) candidates.push(full);
  }

  const adaptersDir = path.join(repoRoot, "adapters");
  if (fs.existsSync(adaptersDir)) {
    for (const entry of fs.readdirSync(adaptersDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const manifest = path.join(adaptersDir, entry.name, "adapter.json");
      if (fs.existsSync(manifest)) candidates.push(manifest);
    }
  }

  for (const file of candidates) {
    JSON.parse(fs.readFileSync(file, "utf8"));
  }
  console.log(`JSON check passed (${candidates.length} file(s)).`);
}

function syntaxCheckMjs() {
  const mjsFiles = walkByExt(repoRoot, ".mjs").sort();
  for (const file of mjsFiles) {
    execFileSync(process.execPath, ["--check", file], {
      cwd: repoRoot,
      stdio: "inherit",
    });
  }
  console.log(`Syntax check passed (${mjsFiles.length} .mjs file(s)).`);
}

function runLint() {
  execFileSync(process.execPath, [path.join(repoRoot, "scripts", "lint-no-prose.mjs")], {
    cwd: repoRoot,
    stdio: "inherit",
  });
}

function runTests() {
  const testDir = path.join(repoRoot, "tests");
  if (!fs.existsSync(testDir)) {
    console.log("No tests/ directory found; skipping tests.");
    return;
  }
  const testFiles = walkByExt(testDir, ".mjs")
    .filter((f) => f.endsWith(".test.mjs"))
    .sort();
  if (testFiles.length === 0) {
    console.log("No *.test.mjs files found; skipping tests.");
    return;
  }
  execFileSync(process.execPath, ["--test", ...testFiles], {
    cwd: repoRoot,
    stdio: "inherit",
  });
}

function main() {
  validateJsonFiles();
  syntaxCheckMjs();
  runLint();
  runTests();
  console.log("verify-repo passed.");
}

main();
