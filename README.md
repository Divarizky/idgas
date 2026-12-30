# IDGAS — I Don't Give A Slop

**Disciplined playbooks, crisp gates, and pluggable execution backends for coding agents — zero npm dependencies, zero ceremony.**

IDGAS combines the best parts of structured engineering loops (pstack), low-friction spec-to-ship workflows (gsd-core), and multi-model review panels into one portable skill pack that works across coding-agent harnesses.

## Why IDGAS Exists

- **Less prose, more signal:** Prompts and playbooks stay tight, actionable, and verifiable.
- **Evidence over vibes:** Work does not finish until a real check runs and passes.
- **Portable across runtimes:** One skill source installs cleanly into Pi, Claude Code, OpenCode, Codex, Antigravity, and Cursor.
- **Zero dependencies:** Pure Node.js >=20 ESM (`.mjs`) with no external npm packages.

## Quickstart

1. Install the skill into your runtime (or all supported runtimes):

```bash
node scripts/install.mjs --runtime pi --link
# or preview first:
node scripts/install.mjs --runtime all --dry-run
```

2. Invoke `/idgas` in your agent session and pick a playbook.

## Playbooks

| Playbook | Purpose |
| :--- | :--- |
| `sprint` | Time-boxed multi-step execution from scoped plan to verified diff |
| `feature` | End-to-end feature delivery with minimal blast radius |
| `bug-fix` | Reproduce, isolate root cause, apply minimal fix, verify |
| `refactor` | Behavior-preserving structural cleanup with tests as guardrails |
| `arena` | Run competing approaches or models and pick the winner on evidence |
| `panel-review` | Parallel multi-angle review of a diff before shipping |
| `handoff` | Distill state, modified paths, and next steps into a clean transfer |
| `drop` | Abort a stalled or polluted attempt cleanly before starting fresh |

## Pluggable Backend Primitives

IDGAS models execution around four minimal primitives in `src/backend/`:

- `spawn` — launch a task inline, in a git worktree, or via an external orchestrator
- `gate` — enforce a pass/fail check before advancing
- `handoff` — transfer distilled context and next steps
- `drop` — terminate or discard a stalled attempt

Supported backends:

- `inline` (default): single-session execution with zero external tools
- `native-worktree`: lightweight `git worktree` helper using `execFile("git", ...)`
- `orchest`: optional adapter for `the-orchest` CLI (gracefully unavailable if missing)

See [the-orchest integration](integrations/the-orchest/README.md) and [tracker integration](integrations/tracker/README.md) for optional runtime connections.

## Harness Adapters

| Runtime | ID | Command Style | Subagents | Worktrees | Manifest |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Pi Coding Agent | `pi` | `slash-skill` | Yes | Yes | [adapter.json](adapters/pi/adapter.json) |
| Claude Code | `claude-code` | `slash-command` | Yes | Yes | [adapter.json](adapters/claude-code/adapter.json) |
| OpenCode | `opencode` | `slash-skill` | Yes | Yes | [adapter.json](adapters/opencode/adapter.json) |
| Codex CLI | `codex` | `prompt-skill` | No | Yes | [adapter.json](adapters/codex/adapter.json) |
| Antigravity (agy) | `antigravity` | `slash-skill` | Yes | Yes | [adapter.json](adapters/antigravity/adapter.json) |
| Cursor | `cursor` | `rule-or-skill` | No | Yes | [adapter.json](adapters/cursor/adapter.json) |

## Scripts & Verification

- `scripts/install.mjs` — Cross-platform installer (`--runtime <name|all>`, `--link` or `--copy`, `--dry-run`)
- `scripts/lint-no-prose.mjs` — Anti-leak and broken relative markdown link checker
- `scripts/verify-repo.mjs` — Validates JSON manifests, checks `.mjs` syntax, runs `lint-no-prose.mjs`, and executes `tests/*.test.mjs`

Run the full suite:

```bash
node scripts/verify-repo.mjs
```

## Anti-Slop Philosophy

- Say what changed and prove it works.
- Keep comments and docs brief; delete filler.
- Prefer one clear mechanism over five configurable abstractions.
- Never commit personal paths, emails, or workspace IDs.

## License

MIT
