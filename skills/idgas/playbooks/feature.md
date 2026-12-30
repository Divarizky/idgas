# Playbook: Feature

**Use when:** Medium risk, new behavior, multi-file change, or nontrivial edge cases.

## Steps

1. **Clarification Clearance**
   - Resolve ambiguous requirements before coding.
   - In `interactive` mode, ask concise questions. In `autonomous` mode, choose the safest repo-consistent default and record it.
2. **Tasks with 100% Traceability**
   - Break the spec into atomic tasks where every task maps 1:1 to a stated requirement.
   - Drop any task that does not trace to a requirement.
3. **Assumption-Delta Check**
   - List assumptions about existing code, APIs, types, or state.
   - Verify each against the actual files; record any delta and adjust tasks before editing.
4. **Implement**
   - Execute tasks in dependency order with minimal diffs.
   - Add tests covering the new behavior and key edge cases.
5. **Review** (`gate`)
   - Run relevant test, lint, and build checks.
   - Inspect `git diff` for scope drift, dead code, and missed edge cases.
6. **Drop** (`drop`)
   - Execute `playbooks/drop.md`.

## Exit Criteria

- Every task traces to a requirement.
- Assumption deltas resolved against real code.
- Checks pass with quoted output.
