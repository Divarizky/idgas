---
name: fix-rules
description: Audit repeated engineering mistakes from repo history and promote them to structural enforcement (architecture, lint/CI, behavior tests, or minimal judgment-call docs).
---

# /fix-rules

Promote repeated failures (`>=2` occurrences) into enforceable checks. Eliminate stale markdown prose once enforced.

## Procedure

1. **Mine Evidence**
   - Inspect `git log`, review history, `DECISIONS.tsv`, and `HANDOFF.json` (skip missing files and note them).
   - Group failures by root cause. Keep ONLY patterns appearing `>=2` times.
   - Cite exact commit SHAs, file paths, or entry IDs for each occurrence.
2. **Choose Highest Enforcement Tier**
   - Select the highest tier that eliminates the failure mode:
     1. **Architecture** — make the invalid state unrepresentable in types, interfaces, or module boundaries.
     2. **Type / Lint / CI check** — fail statically or in CI before merge.
     3. **Behavior test** — lock the regression with a targeted runtime test.
     4. **Docs** — use ONLY for judgment calls that cannot be checked mechanically.
3. **Mandatory Red-Green Proof**
   - Run the new check against a reproduced old bug or failing fixture FIRST and record the exact failing output (Red).
   - Apply the fix or run against the clean codebase and record the exact passing output (Green).
   - Reject any check that passes on the broken case.
4. **Anti-Bloat Cleanup**
   - Delete obsolete markdown rule sentences once enforced by code, lint, or CI.
   - Leave judgment-call rules in docs only if no higher tier applies.
5. **Update Rule-to-Enforcement Table**
   - Maintain one table with exact columns: `Rule | Enforced By | Proof`.

## Output Format

### Repeated Failure Patterns (`>=2x`)
| Pattern | Count | Evidence | Target Tier |
| :--- | :--- | :--- | :--- |
| `<short name>` | `<N>` | `<sha/file/id>, <sha/file/id>` | `<1..4>` |

### Rule-to-Enforcement Table
| Rule | Enforced By | Proof |
| :--- | :--- | :--- |
| `<rule>` | `<path/check/test>` | `RED: <short fail> / GREEN: <short pass>` |

### Removed Prose
- `<path>` — removed obsolete rule `<summary>` (now enforced by `<tier/check>`).

## Constraints

- NEVER add a doc rule when Tier 1–3 can enforce it.
- NEVER mark a check valid without recorded Red-Green proof.
- NEVER keep duplicate prose for a rule now enforced by code, lint, or CI.
