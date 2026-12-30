# Playbook: Refactor

**Use when:** Structural cleanup, extraction, rename, or simplification with zero intended behavior change.

## Steps

1. **Assumption-Delta Check**
   - Verify current behavior, callers, and public contracts before moving code.
   - Ensure existing tests cover the behavior being refactored; add characterization tests if missing.
2. **Minimal Diff**
   - Keep the change strictly behavior-preserving.
   - Separate structural edits from bug fixes or feature changes.
   - Avoid renaming public APIs or changing unrelated formatting.
3. **Gate** (`gate`)
   - Run tests, typecheck, and lint.
   - Verify `git diff` contains no accidental logic changes.
4. **Drop** (`drop`)
   - Execute `playbooks/drop.md`.

## Exit Criteria

- Zero behavior change confirmed by existing/characterization tests.
- Diff is minimal and purely structural.
- All checks pass with quoted output.
