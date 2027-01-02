#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const DEFAULT_HANDOFF_FILE = 'HANDOFF.json';

export function validateHandoff(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Handoff payload must be a JSON object.');
  }
  const goal = typeof data.goal === 'string' ? data.goal.trim() : '';
  const status = typeof data.status === 'string' ? data.status.trim() : '';
  const branch = typeof data.branch === 'string' ? data.branch.trim() : '';
  const nextStep = typeof data.nextStep === 'string' ? data.nextStep.trim() : '';
  const lastErrorSignature =
    data.lastErrorSignature === null || data.lastErrorSignature === undefined
      ? null
      : String(data.lastErrorSignature);
  const attempts = data.attempts ?? 0;

  if (!goal) throw new Error('Handoff "goal" must be a non-empty string.');
  if (!status) throw new Error('Handoff "status" must be a non-empty string.');
  if (!branch) throw new Error('Handoff "branch" must be a non-empty string.');
  if (!nextStep) throw new Error('Handoff "nextStep" must be a non-empty string.');
  if (!Number.isInteger(attempts) || attempts < 0) {
    throw new Error('Handoff "attempts" must be a non-negative integer.');
  }

  let eliminated = [];
  if (data.eliminated !== undefined) {
    if (!Array.isArray(data.eliminated)) {
      throw new Error('Handoff "eliminated" must be an array.');
    }
    eliminated = data.eliminated.map((item, idx) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new Error(`Handoff "eliminated[${idx}]" must be an object with hypothesis and evidence.`);
      }
      const hypothesis = typeof item.hypothesis === 'string' ? item.hypothesis.trim() : '';
      const evidence = typeof item.evidence === 'string' ? item.evidence.trim() : '';
      if (!hypothesis) throw new Error(`Handoff "eliminated[${idx}].hypothesis" must be a non-empty string.`);
      if (!evidence) throw new Error(`Handoff "eliminated[${idx}].evidence" must be a non-empty string.`);
      return { hypothesis, evidence };
    });
  }

  const updatedAt =
    typeof data.updatedAt === 'string' && data.updatedAt.trim()
      ? data.updatedAt.trim()
      : new Date().toISOString();

  return { goal, status, branch, nextStep, lastErrorSignature, attempts, eliminated, updatedAt };
}

export function writeHandoff(filePath = DEFAULT_HANDOFF_FILE, data) {
  const target = resolve(filePath);
  const validated = validateHandoff(data);
  const dir = dirname(target);
  mkdirSync(dir, { recursive: true });
  const tmpPath = resolve(dir, `.handoff-${process.pid}-${randomBytes(4).toString('hex')}.tmp`);
  writeFileSync(tmpPath, `${JSON.stringify(validated, null, 2)}\n`, 'utf8');
  renameSync(tmpPath, target);
  return validated;
}

export function readHandoff(filePath = DEFAULT_HANDOFF_FILE) {
  const target = resolve(filePath);
  if (!existsSync(target)) return null;
  const raw = readFileSync(target, 'utf8');
  return validateHandoff(JSON.parse(raw));
}

export function clearHandoff(filePath = DEFAULT_HANDOFF_FILE) {
  const target = resolve(filePath);
  if (!existsSync(target)) return false;
  unlinkSync(target);
  return true;
}

function parseCliArgs(argv) {
  const cmd = argv[0] ?? 'read';
  const opts = { file: DEFAULT_HANDOFF_FILE };
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--file' && i + 1 < argv.length) opts.file = argv[++i];
    else if (arg === '--goal' && i + 1 < argv.length) opts.goal = argv[++i];
    else if (arg === '--status' && i + 1 < argv.length) opts.status = argv[++i];
    else if (arg === '--branch' && i + 1 < argv.length) opts.branch = argv[++i];
    else if (arg === '--next-step' && i + 1 < argv.length) opts.nextStep = argv[++i];
    else if (arg === '--last-error' && i + 1 < argv.length) opts.lastErrorSignature = argv[++i];
    else if (arg === '--attempts' && i + 1 < argv.length) opts.attempts = Number(argv[++i]);
    else if (arg === '--updated-at' && i + 1 < argv.length) opts.updatedAt = argv[++i];
  }
  return { cmd, opts };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { cmd, opts } = parseCliArgs(process.argv.slice(2));
  try {
    if (cmd === 'write') {
      const saved = writeHandoff(opts.file, opts);
      process.stdout.write(`${JSON.stringify(saved, null, 2)}\n`);
    } else if (cmd === 'read') {
      const data = readHandoff(opts.file);
      process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
    } else if (cmd === 'clear') {
      const removed = clearHandoff(opts.file);
      process.stdout.write(`${JSON.stringify({ cleared: removed, file: resolve(opts.file) })}\n`);
    } else {
      throw new Error(`Unknown command "${cmd}". Expected: write | read | clear`);
    }
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    process.exitCode = 1;
  }
}
