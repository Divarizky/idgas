---
name: unslop
description: Strip AI filler, fluff, hedging, and alibi prose from READMEs, PR bodies, and technical reports while preserving facts, commands, and evidence.
---

# /unslop

Edit text in place (or return rewritten text) to remove AI bloat without losing technical accuracy.

## Remove

- Greetings, sign-offs, and meta-commentary ("Sure!", "I hope this helps", "Let me know if...").
- Filler transitions ("It is worth noting that", "Importantly", "Furthermore", "In summary").
- Alibi prose ("As an AI", "I tried to...", "Due to limitations...", speculative excuses).
- Restated headings and redundant summaries of the same fact.
- Vague adjectives ("robust", "seamless", "comprehensive", "cutting-edge", "modern").

## Keep

- Exact file paths, line numbers, commands, exit codes, and observed output.
- Concrete tradeoffs, blast radius, and unresolved risks.
- Active voice, short bullets, and direct claims backed by evidence.

## Rules

- Do not invent facts, numbers, or test results.
- Preserve markdown headings and required contract sections (e.g., `worker.md` 6-heading format).
- Aim to cut word count by `30–60%` when prose is bloated.
