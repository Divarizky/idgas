#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const adaptersDir = path.join(repoRoot, "adapters");
const skillsSource = path.join(repoRoot, "skills", "idgas");

function expandHome(p) {
  if (!p.startsWith("~")) return path.resolve(p);
  const home = os.homedir();
  return path.join(home, p.slice(1).replace(/^[/\\]+/, ""));
}

function parseArgs(argv) {
  const args = { runtime: "all", dryRun: false, mode: "link" };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--runtime" && argv[i + 1]) {
      args.runtime = argv[i + 1];
      i += 1;
    } else if (token.startsWith("--runtime=")) {
      args.runtime = token.slice("--runtime=".length);
    } else if (token === "--dry-run") {
      args.dryRun = true;
    } else if (token === "--link") {
      args.mode = "link";
    } else if (token === "--copy") {
      args.mode = "copy";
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

function installForAdapter(adapter, { dryRun, mode }) {
  const targetDir = expandHome(adapter.skillsDir);
  const dest = path.join(targetDir, "idgas");

  if (!fs.existsSync(skillsSource)) {
    throw new Error(`Source skill directory not found: ${skillsSource}`);
  }

  console.log(`[${adapter.id}] ${mode} ${skillsSource} -> ${dest}${dryRun ? " (dry-run)" : ""}`);
  if (dryRun) return;

  fs.mkdirSync(targetDir, { recursive: true });
  if (fs.existsSync(dest)) {
    fs.rmSync(dest, { recursive: true, force: true });
  }

  if (mode === "link") {
    const symlinkType = process.platform === "win32" ? "junction" : "dir";
    fs.symlinkSync(skillsSource, dest, symlinkType);
  } else {
    fs.cpSync(skillsSource, dest, { recursive: true });
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      "Usage: node scripts/install.mjs --runtime <name|all> [--link|--copy] [--dry-run]"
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

  for (const adapter of selected) {
    installForAdapter(adapter, args);
  }
}

main();
