#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const DEFAULT_COOLDOWN_MS = 60_000;
export const WARNING_THRESHOLD = 35;
export const CRITICAL_THRESHOLD = 25;

function readState(statePath) {
  if (!statePath || !existsSync(statePath)) return null;
  try {
    return JSON.parse(readFileSync(statePath, 'utf8'));
  } catch {
    return null;
  }
}

function writeState(statePath, state) {
  if (!statePath) return;
  try {
    const target = resolve(statePath);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, `${JSON.stringify(state)}\n`, 'utf8');
  } catch {
    // Fail-open: never crash advisory hook.
  }
}

export function evaluateContext({
  remainingPercent,
  statePath = null,
  now = Date.now(),
  cooldownMs = DEFAULT_COOLDOWN_MS,
} = {}) {
  const pct = Number(remainingPercent);
  if (!Number.isFinite(pct)) {
    return { level: 'unknown', shouldWarn: false, remainingPercent: null, message: '' };
  }

  let level = 'ok';
  let message = '';
  if (pct <= CRITICAL_THRESHOLD) {
    level = 'critical';
    message = `CRITICAL: Context remaining is ${pct}%. Run skills/scripts/handoff.mjs write to checkpoint state before continuing.`;
  } else if (pct <= WARNING_THRESHOLD) {
    level = 'warning';
    message = `WARNING: Context remaining is ${pct}%. Plan to finish current step or prepare a handoff.`;
  }

  if (level === 'ok') {
    return { level, shouldWarn: false, remainingPercent: pct, message: '' };
  }

  const prev = readState(statePath);
  const escalated = prev && prev.level === 'warning' && level === 'critical';
  const withinCooldown = prev && prev.level === level && now - Number(prev.timestamp ?? 0) < cooldownMs;

  if (withinCooldown && !escalated) {
    return { level, shouldWarn: false, debounced: true, remainingPercent: pct, message };
  }

  writeState(statePath, { level, remainingPercent: pct, timestamp: now });
  return { level, shouldWarn: true, debounced: false, remainingPercent: pct, message };
}

function parseInput() {
  const args = process.argv.slice(2);
  let bridgeFile = null;
  let statePath = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--bridge' && i + 1 < args.length) bridgeFile = args[++i];
    else if (args[i] === '--state' && i + 1 < args.length) statePath = args[++i];
  }

  let raw = '';
  if (bridgeFile && existsSync(bridgeFile)) {
    raw = readFileSync(bridgeFile, 'utf8');
  } else if (!process.stdin.isTTY) {
    raw = readFileSync(0, 'utf8');
  }

  if (!raw.trim()) return { remainingPercent: null, statePath };
  const data = JSON.parse(raw);
  const remainingPercent =
    data.remainingPercent ??
    data.remaining_percentage ??
    data.context?.remaining_percentage ??
    data.context?.remainingPercent ??
    null;
  return { remainingPercent, statePath: statePath ?? data.statePath ?? null };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const input = parseInput();
    const result = evaluateContext(input);
    if (result.shouldWarn) {
      process.stdout.write(`${JSON.stringify(result)}\n`);
    }
  } catch {
    // Fail-open by contract.
  }
  process.exitCode = 0;
}
