# Playbook: Handoff

**Use when:** Context is filling up, session must pause, or work is transferring to a fresh worker.

## Steps

1. **Freeze State**
   - Stop starting new edits. Leave the tree in a known state (note any dirty or failing files explicitly).
2. **Write `HANDOFF.json`** (`handoff`)
   - Run `handoff.mjs` to write a structured `HANDOFF.json` containing:
     - Active playbook and `executionPolicy`.
     - Goal and acceptance criteria.
     - Completed tasks and verified commands (with pass/fail output).
     - Open tasks, blockers, and next exact action.
     - Modified files and any known failing checks.
     - Assumptions and decisions made (link `DECISIONS.tsv` if present).
3. **Verify Handoff Completeness**
   - Confirm a fresh worker can resume from `HANDOFF.json` alone without re-reading the prior chat transcript.
4. **Resume in Fresh Worker** (`spawn`)
   - Spawn the new worker with `skills/idgas/worker.md` and `HANDOFF.json`.
   - New worker validates git status and picks up from the recorded next exact action.

## Exit Criteria

- `HANDOFF.json` written via `handoff.mjs` and reflects actual repo state.
- Zero undocumented WIP or hidden assumptions.
