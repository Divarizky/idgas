# Playbook: Autopilot

**Use when:** Unattended multi-task or multi-wave execution across a dependency DAG where independent tasks run in parallel isolated worktrees and stop cleanly at HITL gates.

## Defaults

- `executionPolicy: autonomous`
- `maxConcurrentWorkers: 4`
- `maxRetries: 2`
- `baseBranch`: target integration branch (e.g. `main`)

## Phases

1. **Preflight**
   - Validate task DAG with `detectDependencyCycles(tasks)` — fail fast if any cycle exists.
   - Check write-scope overlap with `findWriteScopeConflicts(tasks)` — serialize or partition conflicting tasks before dispatch.
   - Normalize target branch names with `normalizeBranchName(name)`.
2. **Wave Dispatch** (`spawn`)
   - Select the next ready wave with `resolveReadyBatch(tasks, 4)`.
   - Spawn one isolated worker per task in the wave.
   - Every worker brief MUST be standalone and require reading `skills/idgas/worker.md`.
3. **Reconcile**
   - Inspect each worker's `STATUS` channel alongside actual git commits and diff.
   - If a worker dropped its signal but its commits and verification gate are clean, reconcile the task as `done` instead of re-running it.
4. **Verify & Loop** (`gate`)
   - Run `gate()` per task with safe-skip when both `HEAD` and `baseBranch` `HEAD` are unchanged since the last green check (`shouldSkipGate`).
   - If the same error signature repeats `>=2x`, invoke `runWithEscalation`, spawn a fresh worker, and pass `HANDOFF.json` with `eliminated` hypotheses already ruled out.
5. **Wave Boundary**
   - Acknowledge processed wave events.
   - Record key routing and escalation decisions to `DECISIONS.tsv` (audit-only — NEVER feed `DECISIONS.tsv` back into LLM context).
   - If remaining context drops to `<=25%`, write `HANDOFF.json` (`handoff`) and stop cleanly for session transfer.
6. **Stop / Drop & Cleanup** (`drop`)
   - Stop at a HITL gate before any merge, force-push, deploy, or delete.
   - After an approved drop, run cleanup for dropped worktrees and channels via `gc` and clear completed `HANDOFF.json` so no zombie state remains.

## Escape Hatches

- **Dependency cycle or unresolvable scope conflict** — stop at Preflight and report the exact cycle or overlapping paths.
- **Repeated identical failure (`>=2x`) after fresh-worker escalation** — mark task `BLOCKED`, persist `HANDOFF.json` with `eliminated`, and continue only independent tasks.
- **Context `<=25%`** — finish reconciling active commits, write `HANDOFF.json`, and exit cleanly.
- **Irreversible action requested** — pause at HITL gate with action, affected paths, and blast radius.

## Final Status Report

Emit one table covering every task across all waves:

| Wave | Task | Worker | Status | Evidence | Gap / Note |
| :--- | :--- | :--- | :--- | :--- | :--- |

Use ONLY `PASS`, `ISSUES`, or `BLOCKED` in `Status`. List any open HITL gates or cleared handoff artifacts below the table.

## Exit Criteria

- All ready waves executed or cleanly blocked with `HANDOFF.json`.
- `DECISIONS.tsv` updated for audit only (excluded from prompts).
- HITL gate respected before merge/force-push/deploy/delete.
- Dropped worktrees/channels garbage-collected and completed `HANDOFF.json` cleared.
