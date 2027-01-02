#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const adaptersDir = path.join(repoRoot, "adapters");
const skillsDir = path.join(repoRoot, "skills");
const hooksSource = path.join(repoRoot, "hooks");
const MARKER_FILE = ".idgas-installed.json";
const EXTRA_SKILL_DIRS = new Set(["principles", "dev"]);

function expandHome(p, homeDir) {
  if (!p.startsWith("~")) return path.resolve(p);
  return path.join(homeDir, p.slice(1).replace(/^[/\\]+/, ""));
}

function parseArgs(argv) {
  const args = {
    runtime: "all",
    dryRun: false,
    mode: "link",
    withHooks: false,
    uninstall: false,
    home: os.homedir(),
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--runtime" && argv[i + 1]) {
      args.runtime = argv[i + 1];
      i += 1;
    } else if (token.startsWith("--runtime=")) {
      args.runtime = token.slice("--runtime=".length);
    } else if (token === "--home" && argv[i + 1]) {
      args.home = path.resolve(argv[i + 1]);
      i += 1;
    } else if (token.startsWith("--home=")) {
      args.home = path.resolve(token.slice("--home=".length));
    } else if (token === "--dry-run") {
      args.dryRun = true;
    } else if (token === "--link") {
      args.mode = "link";
    } else if (token === "--copy") {
      args.mode = "copy";
    } else if (token === "--with-hooks") {
      args.withHooks = true;
    } else if (token === "--uninstall") {
      args.uninstall = true;
    } else if (token === "--help" || token === "-h") {
      args.help = true;
    } else {
      throw new Error(`Unknown argument: ${token}`);
    }
  }
  return args;
}

function loadAdapters() {
  if (!fs.existsSync(adaptersDir)) {
    throw new Error(`Adapters directory not found: ${adaptersDir}`);
  }
  const adapters = [];
  for (const entry of fs.readdirSync(adaptersDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const manifestPath = path.join(adaptersDir, entry.name, "adapter.json");
    if (!fs.existsSync(manifestPath)) continue;
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    adapters.push(manifest);
  }
  return adapters.sort((a, b) => a.id.localeCompare(b.id));
}

function discoverSkillEntries() {
  if (!fs.existsSync(skillsDir)) {
    throw new Error(`Skills directory not found: ${skillsDir}`);
  }
  const items = [];
  for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (entry.name === "scripts") continue;
    const source = path.join(skillsDir, entry.name);
    const hasSkillMd = fs.existsSync(path.join(source, "SKILL.md"));
    if (hasSkillMd || EXTRA_SKILL_DIRS.has(entry.name)) {
      items.push({ name: entry.name, source, kind: "skill" });
    }
  }
  return items.sort((a, b) => a.name.localeCompare(b.name));
}

function lstatOrNull(target) {
  try {
    return fs.lstatSync(target);
  } catch (err) {
    if (err && err.code === "ENOENT") return null;
    throw err;
  }
}

function isOwnedByIdgas(dest, expectedSource) {
  const stat = lstatOrNull(dest);
  if (!stat) return false;

  if (stat.isSymbolicLink()) {
    const rawTarget = fs.readlinkSync(dest);
    const resolvedTarget = path.resolve(path.dirname(dest), rawTarget);
    return resolvedTarget === path.resolve(expectedSource);
  }

  if (stat.isDirectory()) {
    const markerPath = path.join(dest, MARKER_FILE);
    if (!fs.existsSync(markerPath)) return false;
    try {
      const marker = JSON.parse(fs.readFileSync(markerPath, "utf8"));
      return marker.owner === "idgas" && path.resolve(marker.source) === path.resolve(expectedSource);
    } catch {
      return false;
    }
  }

  return false;
}

function installEntry(runtimeId, { source, dest, kind, mode, dryRun }) {
  if (!fs.existsSync(source)) {
    throw new Error(`Source ${kind} directory not found: ${source}`);
  }

  const existing = lstatOrNull(dest);
  if (existing && !isOwnedByIdgas(dest, source)) {
    console.log(`[${runtimeId}] skip ${dest} (existing non-idgas ${kind})`);
    return;
  }

  console.log(`[${runtimeId}] ${mode} ${source} -> ${dest}${dryRun ? " (dry-run)" : ""}`);
  if (dryRun) return;

  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (existing) {
    fs.rmSync(dest, { recursive: true, force: true });
  }

  if (mode === "link") {
    const symlinkType = process.platform === "win32" ? "junction" : "dir";
    fs.symlinkSync(source, dest, symlinkType);
  } else {
    fs.cpSync(source, dest, { recursive: true });
    const markerPath = path.join(dest, MARKER_FILE);
    fs.writeFileSync(
      markerPath,
      `${JSON.stringify({ owner: "idgas", kind, source: path.resolve(source) }, null, 2)}\n`,
      "utf8"
    );
  }
}

function uninstallEntry(runtimeId, { source, dest, kind, dryRun }) {
  const existing = lstatOrNull(dest);
  if (!existing) return;

  if (!isOwnedByIdgas(dest, source)) {
    console.log(`[${runtimeId}] skip ${dest} (existing non-idgas ${kind})`);
    return;
  }

  console.log(`[${runtimeId}] remove ${dest}${dryRun ? " (dry-run)" : ""}`);
  if (dryRun) return;

  fs.rmSync(dest, { recursive: true, force: true });
}

function processAdapter(adapter, entries, args) {
  const targetSkillsDir = expandHome(adapter.skillsDir, args.home);

  for (const entry of entries) {
    const dest = path.join(targetSkillsDir, entry.name);
    if (args.uninstall) {
      uninstallEntry(adapter.id, { source: entry.source, dest, kind: entry.kind, dryRun: args.dryRun });
    } else {
      installEntry(adapter.id, {
        source: entry.source,
        dest,
        kind: entry.kind,
        mode: args.mode,
        dryRun: args.dryRun,
      });
    }
  }

  if (adapter.hooksDir && (args.withHooks || args.uninstall)) {
    const targetHooksDir = expandHome(adapter.hooksDir, args.home);
    const hooksDest = path.join(targetHooksDir, "idgas");
    if (args.uninstall) {
      uninstallEntry(adapter.id, { source: hooksSource, dest: hooksDest, kind: "hooks", dryRun: args.dryRun });
    } else {
      installEntry(adapter.id, {
        source: hooksSource,
        dest: hooksDest,
        kind: "hooks",
        mode: args.mode,
        dryRun: args.dryRun,
      });
    }
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      "Usage: node scripts/install.mjs --runtime <name|all> [--link|--copy] [--with-hooks] [--uninstall] [--home <dir>] [--dry-run]"
    );
    return;
  }

  const adapters = loadAdapters();
  const selected =
    args.runtime === "all"
      ? adapters
      : adapters.filter((a) => a.id === args.runtime);

  if (selected.length === 0) {
    const available = adapters.map((a) => a.id).join(", ");
    throw new Error(`Runtime "${args.runtime}" not found. Available: ${available}`);
  }

  const entries = discoverSkillEntries();
  for (const adapter of selected) {
    processAdapter(adapter, entries, args);
  }
}

main();
