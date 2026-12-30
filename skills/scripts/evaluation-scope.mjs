#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

function runGit(args, cwd) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function splitLines(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function matchesPattern(filePath, pattern) {
  if (!pattern) return false;
  if (pattern.includes('*')) {
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    return new RegExp(`^${escaped}$`).test(filePath);
  }
  return filePath === pattern || filePath.startsWith(pattern.endsWith('/') ? pattern : `${pattern}/`) || filePath.includes(pattern);
}

export function resolveEvaluationScope({
  cwd = process.cwd(),
  commits = [],
  range = null,
  staged = false,
  dirty = false,
  include = [],
  exclude = [],
} = {}) {
  const collected = new Set();
  const dropped = [];
  let degraded = false;

  const addFiles = (list) => {
    for (const file of list) {
      collected.add(file.replace(/\\/g, '/'));
    }
  };

  for (const commit of commits) {
    try {
      const out = runGit(['diff-tree', '--root', '--no-commit-id', '--name-only', '-r', commit], cwd);
      addFiles(splitLines(out));
    } catch {
      degraded = true;
    }
  }

  if (range) {
    try {
      const out = runGit(['diff', '--name-only', range], cwd);
      addFiles(splitLines(out));
    } catch {
      degraded = true;
    }
  }

  if (staged) {
    try {
      const out = runGit(['diff', '--cached', '--name-only'], cwd);
      addFiles(splitLines(out));
    } catch {
      degraded = true;
    }
  }

  if (dirty) {
    try {
      const tracked = runGit(['diff', '--name-only'], cwd);
      const untracked = runGit(['ls-files', '--others', '--exclude-standard'], cwd);
      addFiles(splitLines(tracked));
      addFiles(splitLines(untracked));
    } catch {
      degraded = true;
    }
  }

  const files = [];
  for (const file of [...collected].sort()) {
    const isExcluded = exclude.some((pat) => matchesPattern(file, pat));
    const isIncluded = include.length === 0 || include.some((pat) => matchesPattern(file, pat));
    if (isExcluded || !isIncluded) {
      dropped.push(file);
    } else {
      files.push(file);
    }
  }

  let status = 'resolved';
  if (degraded) status = 'degraded';
  else if (files.length === 0) status = 'empty';

  return { status, files, dropped };
}

function parseCliArgs(argv) {
  const opts = {
    cwd: process.cwd(),
    commits: [],
    range: null,
    staged: false,
    dirty: false,
    include: [],
    exclude: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--range' && i + 1 < argv.length) opts.range = argv[++i];
    else if (arg === '--cwd' && i + 1 < argv.length) opts.cwd = argv[++i];
    else if (arg === '--include' && i + 1 < argv.length) opts.include.push(argv[++i]);
    else if (arg === '--exclude' && i + 1 < argv.length) opts.exclude.push(argv[++i]);
    else if (arg === '--staged') opts.staged = true;
    else if (arg === '--dirty') opts.dirty = true;
    else if (arg === '--json') { /* JSON is default output */ }
    else if (!arg.startsWith('--')) opts.commits.push(arg);
  }
  return opts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const opts = parseCliArgs(process.argv.slice(2));
  const result = resolveEvaluationScope(opts);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}
