# Playbook: Drop

**Use when:** Final release gate at the end of every playbook before commit or PR.

## Steps

1. **Evaluation-Scope Gate**
   - Confirm `git diff` touches only files required by the spec.
   - Revert unrelated edits, debug prints, or stray files.
2. **Checks** (`gate`)
   - Run relevant test, typecheck, lint, and build commands.
   - Fail closed if any check is red or unrun.
3. **Cleanup Gate**
   - Remove temporary scripts, unused imports, commented-out code, and dead artifacts.
4. **Comment & Constraint Hygiene**
   - Remove narration/alibi comments and new suppressions caught by `cleanup-gate.mjs`.
   - For constraint comments (e.g. `do not remove`, `must stay in sync`), propose encoding them as a type, lint rule, or test.
5. **Injection Scan**
   - Scan diffs, configs, and generated strings for secrets, tokens, untrusted prompt injections, unsafe shell interpolation, or hardcoded local paths.
6. **Unslop**
   - Run `/unslop` on the PR body, final report, and any updated docs/READMEs.
   - Enforce `worker.md` output contract (`<=40` lines).
7. **Commit / PR (HITL Confirmation)**
   - Stop and ask for explicit user confirmation before committing, pushing, or opening a PR.
   - Include: proposed action, affected files, and blast radius.
8. **Loop 4 Promotion Rule**
   - If the **same error occurred `2x`**, promote the guard into a **type, lint rule, or automated script**—never just prose or a reminder comment.

## Exit Criteria

- Scope clean, checks green, cleanup done, injection scan clean, report unslopped.
- User confirmed commit/PR (when requested).
- Repeated errors (`2x`) promoted to type/lint/script.
