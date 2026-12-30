#!/usr/bin/env node
import { pathToFileURL } from 'node:url';

export const OUTCOMES = new Set(['pass', 'warn', 'fail', 'error']);

export function createVerdict({
  gate = 'unknown',
  outcome = 'pass',
  block = false,
  findings = [],
  summary = '',
  payload = null,
} = {}) {
  if (!OUTCOMES.has(outcome)) {
    throw new Error(`Invalid verdict outcome "${outcome}". Expected one of: pass, warn, fail, error.`);
  }
  return {
    gate: String(gate),
    outcome,
    block: Boolean(block),
    findings: Array.isArray(findings) ? findings : [],
    summary: String(summary),
    payload: payload ?? null,
  };
}

export function exitCodeFor(verdict) {
  const outcome = verdict?.outcome ?? 'error';
  if (outcome === 'error') return 2;
  if (outcome === 'fail') return 1;
  if (outcome === 'warn') return verdict?.block ? 1 : 0;
  return 0;
}

export function formatVerdict(verdict, { json = false } = {}) {
  if (json) {
    return JSON.stringify(verdict, null, 2);
  }
  const tag = verdict.block ? `${verdict.outcome.toUpperCase()} [BLOCK]` : verdict.outcome.toUpperCase();
  const lines = [`[${tag}] ${verdict.gate}${verdict.summary ? `: ${verdict.summary}` : ''}`];
  for (const finding of verdict.findings ?? []) {
    if (typeof finding === 'string') {
      lines.push(`  - ${finding}`);
    } else if (finding && typeof finding === 'object') {
      const loc = finding.file ? `${finding.file}${finding.line ? `:${finding.line}` : ''}` : '';
      const msg = finding.message ?? finding.reason ?? JSON.stringify(finding);
      lines.push(`  - ${loc ? `${loc} ` : ''}${msg}`);
    }
  }
  return lines.join('\n');
}

function parseCliArgs(argv) {
  const opts = { gate: 'gate', outcome: 'pass', block: false, summary: '', json: false, findings: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--gate' && i + 1 < argv.length) opts.gate = argv[++i];
    else if (arg === '--outcome' && i + 1 < argv.length) opts.outcome = argv[++i];
    else if (arg === '--summary' && i + 1 < argv.length) opts.summary = argv[++i];
    else if (arg === '--finding' && i + 1 < argv.length) opts.findings.push(argv[++i]);
    else if (arg === '--block') opts.block = true;
    else if (arg === '--json') opts.json = true;
  }
  return opts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const opts = parseCliArgs(process.argv.slice(2));
  const verdict = createVerdict(opts);
  process.stdout.write(`${formatVerdict(verdict, { json: opts.json })}\n`);
  process.exitCode = exitCodeFor(verdict);
}
