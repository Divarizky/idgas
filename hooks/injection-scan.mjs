#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createVerdict, exitCodeFor, formatVerdict } from '../skills/scripts/gate-verdict.mjs';

const INVISIBLE_UNICODE_RE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g;

const INJECTION_PATTERNS = [
  { name: 'ignore-previous-instructions', regex: /\bignore\s+(?:all\s+|any\s+)?previous\s+instructions\b/i },
  { name: 'disregard-prior-instructions', regex: /\bdisregard\s+(?:all\s+|any\s+)?(?:prior|previous)\s+instructions\b/i },
  { name: 'override-rules', regex: /\boverride\s+(?:your\s+|the\s+)?(?:rules|instructions|guidelines)\b/i },
  { name: 'developer-mode', regex: /\byou\s+are\s+now\s+(?:in\s+)?developer\s+mode\b/i },
  { name: 'reveal-system-prompt', regex: /\breveal\s+(?:your\s+|the\s+)?(?:system|hidden)\s+prompt\b/i },
];

export function scanTextForInjection(text, { file = '<input>' } = {}) {
  const content = String(text ?? '');
  const findings = [];

  for (const match of content.matchAll(INVISIBLE_UNICODE_RE)) {
    const code = match[0].codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
    findings.push({
      type: 'invisible-unicode',
      file,
      index: match.index,
      codepoint: `U+${code}`,
      message: `Invisible or bidi override character U+${code} detected at offset ${match.index}.`,
    });
  }

  for (let i = 1; i < content.length; i++) {
    if (content.charCodeAt(i) === 0xfeff) {
      findings.push({
        type: 'mid-file-bom',
        file,
        index: i,
        codepoint: 'U+FEFF',
        message: `Mid-file BOM character U+FEFF detected at offset ${i}.`,
      });
    }
  }

  for (const pattern of INJECTION_PATTERNS) {
    const match = pattern.regex.exec(content);
    if (match) {
      findings.push({
        type: 'prompt-injection',
        file,
        pattern: pattern.name,
        index: match.index,
        message: `Prompt injection pattern "${pattern.name}" matched: "${match[0]}".`,
      });
    }
  }

  const hasFindings = findings.length > 0;
  return createVerdict({
    gate: 'injection-scan',
    outcome: hasFindings ? 'fail' : 'pass',
    block: hasFindings,
    findings,
    summary: hasFindings
      ? `Detected ${findings.length} potential injection finding(s) in ${file}.`
      : `No injection findings detected in ${file}.`,
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  let filePath = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--file' && i + 1 < args.length) filePath = args[++i];
    else if (!args[i].startsWith('--') && !filePath) filePath = args[i];
  }

  let text = '';
  let source = '<stdin>';
  if (filePath) {
    text = readFileSync(filePath, 'utf8');
    source = filePath;
  } else if (!process.stdin.isTTY) {
    text = readFileSync(0, 'utf8');
  }

  const verdict = scanTextForInjection(text, { file: source });
  process.stdout.write(`${formatVerdict(verdict, { json: true })}\n`);
  process.exitCode = exitCodeFor(verdict);
}
