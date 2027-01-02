#!/usr/bin/env node
/**
 * Audit trail only — NOT for LLM consumption.
 * Do not inject rejected options from DECISIONS.tsv into worker prompts or context.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const DEFAULT_DECISION_LOG = 'DECISIONS.tsv';
export const HEADER = 'timestamp\tstep\tdecision\tevidence\trejected';

export function sanitizeField(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[\t\r\n]+/g, ' ').trim();
}

export function initDecisionLog(filePath = DEFAULT_DECISION_LOG) {
  const target = resolve(filePath);
  mkdirSync(dirname(target), { recursive: true });
  if (!existsSync(target) || readFileSync(target, 'utf8').trim() === '') {
    writeFileSync(target, `${HEADER}\n`, 'utf8');
  }
  return target;
}

export function appendDecision(
  filePath = DEFAULT_DECISION_LOG,
  { timestamp, step, decision, evidence = '', rejected = '' } = {},
) {
  const target = initDecisionLog(filePath);
  const entry = {
    timestamp: sanitizeField(timestamp ?? new Date().toISOString()),
    step: sanitizeField(step),
    decision: sanitizeField(decision),
    evidence: sanitizeField(evidence),
    rejected: sanitizeField(rejected),
  };
  const line = `${entry.timestamp}\t${entry.step}\t${entry.decision}\t${entry.evidence}\t${entry.rejected}\n`;
  appendFileSync(target, line, 'utf8');
  return entry;
}

export function readDecisions(filePath = DEFAULT_DECISION_LOG) {
  const target = resolve(filePath);
  if (!existsSync(target)) return [];
  const lines = readFileSync(target, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.length > 0);
  if (lines.length === 0) return [];
  const startIndex = lines[0] === HEADER ? 1 : 0;
  return lines.slice(startIndex).map((line) => {
    const [timestamp = '', step = '', decision = '', evidence = '', rejected = ''] = line.split('\t');
    return { timestamp, step, decision, evidence, rejected };
  });
}

function parseCliArgs(argv) {
  const cmd = argv[0] ?? 'read';
  const opts = { file: DEFAULT_DECISION_LOG };
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--file' && i + 1 < argv.length) opts.file = argv[++i];
    else if (arg === '--timestamp' && i + 1 < argv.length) opts.timestamp = argv[++i];
    else if (arg === '--step' && i + 1 < argv.length) opts.step = argv[++i];
    else if (arg === '--decision' && i + 1 < argv.length) opts.decision = argv[++i];
    else if (arg === '--evidence' && i + 1 < argv.length) opts.evidence = argv[++i];
    else if (arg === '--rejected' && i + 1 < argv.length) opts.rejected = argv[++i];
  }
  return { cmd, opts };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { cmd, opts } = parseCliArgs(process.argv.slice(2));
  try {
    if (cmd === 'init') {
      const path = initDecisionLog(opts.file);
      process.stdout.write(`${JSON.stringify({ initialized: true, file: path })}\n`);
    } else if (cmd === 'append') {
      const entry = appendDecision(opts.file, opts);
      process.stdout.write(`${JSON.stringify(entry, null, 2)}\n`);
    } else if (cmd === 'read') {
      const entries = readDecisions(opts.file);
      process.stdout.write(`${JSON.stringify(entries, null, 2)}\n`);
    } else {
      throw new Error(`Unknown command "${cmd}". Expected: init | append | read`);
    }
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    process.exitCode = 1;
  }
}
