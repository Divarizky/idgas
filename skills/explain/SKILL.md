---
name: explain
description: Read-only architecture walkthrough of a feature, module, or execution path. Identifies ownership, runtime flow, reuse candidates, and risks with grounded file/symbol references.
---

# /explain

Read-only architecture walkthrough. NEVER modify source files.

## Procedure

1. **Scope**
   - Extract the target feature, module, or symbol from the request.
   - If the request names no target, ask for one path or symbol and stop.
2. **Read-Only Pass** (`spawn`)
   - Spawn one read-only subagent with the target scope and `skills/idgas/worker.md` read-only instructions.
   - Require every claim to cite an exact `path` or `path:symbol` verified in the workspace.
   - If subagents are unavailable, run the same read-only pass directly using search and file reads.
3. **Emit Structured Output**
   - Output the four required sections below; omit prose filler and unverified speculation.
4. **Optional Predicate Log**
   - If a durable architecture fact is missing from `CONTEXT.md`, append a single-line predicate proposal at the end of the response.
   - Write to `CONTEXT.md` ONLY when explicitly requested by the user.

## Required Output Format

### Ownership
- `<path>` — `<module/symbol>` owns `<responsibility>`.

### Runtime Flow
- `<entry path:symbol>` -> `<intermediate path:symbol>` -> `<exit/side-effect path:symbol>`.

### Reuse Candidates
- `<existing path:symbol>` — reuse for `<need>` instead of duplicating `<new logic>`.
- If none exist in the codebase, state: `None found; new helper required.`

### Risks / Constraints
- `<path:symbol>` — `<failure mode, coupling, or invariant>`.

### CONTEXT.md Proposal (Optional)
- `<predicate>(<subject>, <object>) — <1-line verified fact>.`

## Grounding Rules

- MUST cite a real workspace `path` or `path:symbol` for every claim.
- MUST label unknowns as `UNKNOWN` and name the exact file or check needed to resolve them.
- NEVER propose code edits, refactors, or speculative architecture diagrams inside `/explain`.
