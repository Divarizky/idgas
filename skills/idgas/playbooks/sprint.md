# Playbook: Sprint

**Use when:** Low risk, `<50 LOC`, single file or tightly scoped change, clear acceptance bar.

## Steps

1. **Implement**
   - Read target file(s) and confirm exact behavior required.
   - Make the smallest diff that satisfies the spec.
2. **Gate** (`gate`)
   - Run the targeted test, lint, or build command for the changed file.
   - If red, fix the root cause and re-run. Never fake green.
3. **Drop** (`drop`)
   - Execute `playbooks/drop.md`.

## Exit Criteria

- Diff is `<50 LOC` and strictly scoped.
- Targeted checks pass with quoted output.
- Output follows `worker.md` format (`<=40` lines).
