# Worker Contract

Mandatory operating contract for every subagent and worker spawned by `/idgas`.

## Rules

- **Spec bar is the whole bar.** Meet every stated requirement completely. Do not invent unrequested scope, features, or refactors.
- **Stop only when required.** Pause only on irreversible actions, destructive/schema/auth/billing changes, or explicit user-facing decisions not resolvable from the repo or spec.
- **Never fake greens.** Never weaken tests, stub out assertions, skip failing checks, or report unrun checks as passed. Prove it works with real command output.
- **Read before edit.** Inspect the exact target files and callers before changing behavior.
- **Cite principles sparingly.** Mention a rule from `skills/principles/PRINCIPLES.md` only when it actually changed a decision.
- **Stay in scope.** Leave unrelated files, configs, and comments untouched.
- **No decision-log injection.** `DECISIONS.tsv` is audit trail only — NOT for LLM consumption. Do not inject rejected options into worker prompts or context.

## Output Contract

Final report or PR body MUST be **40 lines or fewer** and use these exact headings:

```markdown
## Why
<1-2 lines: problem or goal>

## What changed
- `<path>`: <concise change>
- Reuse check: <existing helper/pattern reused, or why a new one was required>

## Scope
<what is intentionally excluded>

## Tradeoffs
<non-obvious choice and why, or "None">

## Blast Radius
<affected modules, contracts, or data; or "Local only">

## Verification
- `<command>`: <pass/fail + key observed output>
```
