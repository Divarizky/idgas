---
name: setup-idgas
description: Detect available models, select a backend, and write local idgas config mapping code, reviewer, panel, and mechanical roles plus optional CONTEXT.md predicates.
---

# /setup-idgas

Initialize local `idgas` configuration for the current repository or environment.

## Steps

1. **Detect Available Models**
   - Inspect available models/providers exposed by the active harness or CLI.
   - Group candidates by model family so `panel-review` can enforce `2–3` distinct families.
2. **Map Roles**
   - Write local config mapping:
     - `code` — primary implementation model.
     - `reviewer` — single-pass diff/spec reviewer.
     - `panel` — list of `2–3` distinct model families for `panel-review.md`.
     - `mechanical` — fast, low-cost model for formatting, search, or simple checks.
3. **Select Backend**
   - Bind the 4 primitives (`spawn`, `gate`, `handoff`, `drop`) to the active runtime/backend (e.g., native subagents, CLI runner, or local scripts).
4. **Optional `CONTEXT.md` Predicates**
   - If the user wants repo-specific routing hints, add compact predicates in `CONTEXT.md` (e.g., paths that auto-escalate to `panel-review.md`, required test commands, forbidden directories).
5. **Confirm & Save**
   - Write only the local config file (keep secrets out of git; use env vars for keys).
   - Output a compact summary table of detected families, role mappings, and backend.
