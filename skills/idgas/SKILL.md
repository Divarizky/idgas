---
name: idgas
description: Single-door router for the idgas (I Don't Give A Slop) engineering workflow. Selects a playbook, execution policy, and backend primitives, then executes with strict verification and minimal prose.
---

# /idgas

Single-door router. Pick one playbook and one execution policy. Load only the chosen playbook plus `skills/principles/PRINCIPLES.md`.

## Two Axes

1. **Playbook** — workflow shape chosen by risk triage below.
2. **Execution Policy** (`executionPolicy`):
   - `interactive` — pause at clarification, design selection, and irreversible gates.
   - `autonomous` — proceed end-to-end without mid-task confirmation; stop only on irreversible actions, destructive schema/auth/billing changes, or missing user-facing decisions.

## Global Rule: Reuse Before Writing

- On any existing codebase, search existing symbols, helpers, and patterns before writing new code.
- Write a new function or module only if none exists or extending the existing one would break module boundaries.

## Risk Triage

| Signal | Risk | Playbook |
| :--- | :--- | :--- |
| `<50 LOC`, single file/module, clear spec | Low | `playbooks/sprint.md` |
| New behavior, multi-file, unclear edge cases | Medium | `playbooks/feature.md` |
| Failing test, regression, runtime defect | Medium | `playbooks/bug-fix.md` |
| Structure change, no behavior change | Medium | `playbooks/refactor.md` |
| Divergent design, competing approaches | Medium–High | `playbooks/arena.md` |
| Parallel coverage/slices across independent files or checks | Medium | `playbooks/swarm.md` |
| Unattended multi-task / multi-wave DAG run | Medium–High | `playbooks/autopilot.md` |
| Security, auth, schema, billing, high blast radius | High | `playbooks/panel-review.md` |
| Pause, context limit, session transfer | Any | `playbooks/handoff.md` |
| Final gate before commit/PR | Any | `playbooks/drop.md` |

## Pluggable Backend Primitives

Every playbook invokes 4 backend-agnostic primitives:

1. `spawn` — launch an isolated subagent/worker with a bounded brief.
2. `gate` — run checks, lint, tests, or diff audits and fail closed on red.
3. `handoff` — serialize state to `HANDOFF.json` for a fresh worker.
4. `drop` — run the final release gate (`playbooks/drop.md`) before commit/PR.

Configure backend mappings via `/setup-idgas`.

## Worker Contract (Mandatory)

- Every subagent or worker MUST read `skills/idgas/worker.md` before executing.
- Never omit `worker.md` from a `spawn` brief.

## Principles Reference

- Core engineering principles live in `skills/principles/PRINCIPLES.md`.
- Cite a principle only when it directly changed a decision.

## Supporting Skills

- `/setup-idgas` — detect models, map roles, configure backend and optional `CONTEXT.md` predicates.
- `/idgas-help` — pick the right playbook and output a ready-to-run prompt.
- `/unslop` — strip AI filler and alibi prose from READMEs, PR bodies, and reports.
- `/verify-project` — scaffold a project-local verification skill and compact feature map.
- `/explain` — read-only architecture explanation and reuse lookup on an existing codebase.
- `/fix-rules` — audit recurring mistakes and promote enforcement into structure (types, lint, tests, gates).
