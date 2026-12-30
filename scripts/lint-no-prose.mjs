#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

const IGNORE_DIRS = new Set([".git", "node_modules", ".worktrees"]);
const TEXT_EXTENSIONS = new Set([".md", ".mjs", ".js", ".json", ".yml", ".yaml", ".txt"]);

const RULES = [
  {
    name: "personal-unix-home-path",
    regex: new RegExp("(?:/" + "home/[a-zA-Z0-9._-]+/|/" + "Users/[a-zA-Z0-9._-]+/)", "g"),
  },
  {
    name: "personal-windows-home-path",
    regex: new RegExp("[A-Za-z]:\\\\" + "Users\\\\[a-zA-Z0-9._-]+\\\\", "g"),
  },
  {
    name: "notion-collection-id",
    regex: new RegExp("collec" + "tion://[a-f0-9-]+", "gi"),
  },
  {
    name: "personal-email",
    regex: /[a-zA-Z0-9._%+-]+@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g,
    filter(match) {
      const domain = match.split("@")[1]?.toLowerCase() ?? "";
      return domain !== "example.com" && !domain.endsWith(".example.com");
    },
  },
];

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
    } else if (TEXT_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

function checkMarkdownLinks(filePath, content, findings) {
  const linkRegex = /\[[^\]]*\]\(([^)]+)\)/g;
  let match;
  while ((match = linkRegex.exec(content)) !== null) {
    const rawTarget = match[1].trim().split(/\s+/)[0];
    if (
      !rawTarget ||
      rawTarget.startsWith("http://") ||
      rawTarget.startsWith("https://") ||
      rawTarget.startsWith("mailto:") ||
      rawTarget.startsWith("#")
    ) {
      continue;
    }
    const targetWithoutAnchor = rawTarget.split("#")[0];
    if (!targetWithoutAnchor) continue;
    const resolved = path.resolve(path.dirname(filePath), targetWithoutAnchor);
    if (!fs.existsSync(resolved)) {
      const rel = path.relative(repoRoot, filePath);
      findings.push(`${rel}: broken-link -> ${rawTarget}`);
    }
  }
}

function main() {
  const files = walk(repoRoot);
  const findings = [];

  for (const filePath of files) {
    const content = fs.readFileSync(filePath, "utf8");
    const rel = path.relative(repoRoot, filePath);

    for (const rule of RULES) {
      rule.regex.lastIndex = 0;
      let match;
      while ((match = rule.regex.exec(content)) !== null) {
        if (rule.filter && !rule.filter(match[0])) continue;
        findings.push(`${rel}: ${rule.name} -> ${match[0]}`);
      }
    }

    if (path.extname(filePath).toLowerCase() === ".md") {
      checkMarkdownLinks(filePath, content, findings);
    }
  }

  if (findings.length > 0) {
    console.error("lint-no-prose failed:");
    for (const item of findings) {
      console.error(`  - ${item}`);
    }
    process.exit(1);
  }

  console.log(`lint-no-prose passed (${files.length} files checked).`);
}

main();
