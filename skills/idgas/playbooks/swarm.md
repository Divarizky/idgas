# Playbook: Swarm

**Use when:** Independent parallel coverage or fan-out across `N` distinct workers (slices, audits, or multi-target verification). Use `playbooks/arena.md` instead when competing approaches race on the same problem.

## Steps

1. **Frame**
   - Define a binary `done` predicate.
   - Choose `shape`:
     - `slice` — disjoint work units partitioned across `N` workers.
     - `race` — identical contract run by `N` workers for latency or independent confirmation.
     - `mixed` — disjoint slices plus redundant checks on high-risk slices.
   - Choose `selection` rule:
     - `first-pass` — stop on first worker meeting the `done` predicate.
     - `rank-all` — collect and score all worker outputs.
     - `best-of` — pick the single highest-ranked valid output.
2. **Fan Out** (`spawn`)
   - Assign isolated writable outputs per worker (separate files, dirs, or worktrees).
   - Every worker brief MUST be standalone and include `skills/idgas/worker.md`.
   - When verifying, include the exact target commit SHA and verification method in every brief.
   - Cap each worker to one bounded unit with an explicit output path and check command.
3. **Aggregate**
   - Collect worker results against the `done` predicate.
   - Drop any claim missing executable evidence (command, exit status, or cited path).
   - NEVER paste raw worker logs or full file dumps into the final report.
4. **Report**
   - Emit one status table covering every assigned unit:
     `| Unit | Worker | Status | Evidence | Gap / Note |`
   - Use ONLY `PASS`, `ISSUES`, or `BLOCKED` in `Status`.
   - List remaining gaps and dropped unverified claims immediately below the table.

## Exit Criteria

- `done` predicate evaluated against all non-dropped worker outputs per the `selection` rule.
- All outputs isolated; no unmerged conflicting writes.
- Final report contains the single status table, gaps, and dropouts with zero raw dumps.
