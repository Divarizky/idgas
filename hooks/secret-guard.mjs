#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';

export const SAFE_ENV_TEMPLATES = new Set([
  '.env.example',
  '.env.sample',
  '.env.template',
  '.env.dist',
]);

export function isSecretPath(filePath) {
  if (!filePath || typeof filePath !== 'string') return false;
  const name = basename(filePath.trim()).toLowerCase();
  if (!name) return false;
  if (SAFE_ENV_TEMPLATES.has(name)) return false;
  if (name === '.env' || name.startsWith('.env.')) return true;
  if (name === '.secrets' || name.startsWith('.secrets.') || name.startsWith('.secrets')) return true;
  return false;
}

export function extractTargetPath(payload) {
  if (!payload || typeof payload !== 'object') return '';
  return (
    payload.tool_input?.file_path ??
    payload.tool_input?.path ??
    payload.input?.file_path ??
    payload.input?.path ??
    payload.file_path ??
    payload.path ??
    ''
  );
}

export function checkSecretGuard(filePath) {
  const target = typeof filePath === 'string' ? filePath.trim() : extractTargetPath(filePath);
  if (isSecretPath(target)) {
    return {
      decision: 'deny',
      path: target,
      reason: `Access to secret file "${basename(target)}" is blocked by secret-guard.`,
    };
  }
  return {
    decision: 'allow',
    path: target,
    reason: 'Path is not a protected secret file.',
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  let target = args[0] ?? '';

  if (!target && !process.stdin.isTTY) {
    try {
      const raw = readFileSync(0, 'utf8').trim();
      if (raw) {
        const parsed = JSON.parse(raw);
        target = extractTargetPath(parsed);
      }
    } catch {
      target = '';
    }
  }

  const result = checkSecretGuard(target);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exitCode = result.decision === 'deny' ? 1 : 0;
}
