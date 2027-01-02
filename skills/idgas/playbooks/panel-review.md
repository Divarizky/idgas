# Playbook: Panel Review

**Use when:** High risk (security, auth, billing, schema migration, public API break, high blast radius).

## Steps

1. **Assemble Panel** (`spawn`)
   - Spawn `2–3` reviewers from **different model families** in parallel (configured via `/setup-idgas`).
   - Every reviewer MUST read `skills/idgas/worker.md` and review the same diff and spec.
2. **Evidence-Only Findings**
   - Require every finding to include:
     - Severity: `P0` (critical/exploit/data loss), `P1` (correctness/major regression), `P2` (minor/cleanup).
     - Optional status label: `PRESENT_BEHAVIOR_UNVERIFIED` (code exists and is wired, behavior not yet exercised) or `coincidental_reliance` (passes by coincidence rather than enforced invariant).
     - Exact file and line reference.
     - **Repro command + actual output** proving the issue.
   - Reject speculative findings without reproducible evidence.
3. **Disposition & Accepted Risks Log**
   - Assign every confirmed finding a disposition: `mitigate` (fix now), `accept` (known risk with owner + rationale), or `transfer` (external/follow-up ticket).
   - Record `accept` entries in the **Accepted Risks Log** (file/rule, rationale, revisit trigger) so accepted risks do not resurface in later review rounds.
4. **Loop 3 Escalation Rule**
   - If the panel surfaces **`2x` P0/P1** findings (or the same P0/P1 repeats across review rounds), **escalate immediately**: stop merging, surface the evidence to the user (or switch to `bug-fix.md` / `arena.md` to re-examine the design).
5. **Resolve & Re-verify** (`gate`)
   - Fix confirmed P0/P1 findings with minimal diffs and re-run checks.
   - Re-review changed areas if any P0/P1 was fixed.
6. **Drop** (`drop`)
   - Execute `playbooks/drop.md`.

## Exit Criteria

- `2–3` different model families completed independent reviews.
- Zero unresolved P0/P1 findings with reproducible evidence.
- Loop 3 escalation triggered if `2x` P0/P1 occurred.
