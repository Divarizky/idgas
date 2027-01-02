# IDGAS — I Don't Give A Slop

**Disciplined playbooks, crisp gates, and pluggable execution backends for coding agents — zero npm dependencies, zero ceremony.**

IDGAS combines the best parts of structured engineering loops (pstack), low-friction spec-to-ship workflows (gsd-core), and multi-model review panels into one portable skill pack that works across coding-agent harnesses.

## Why IDGAS Exists

- **Less prose, more signal:** Prompts and playbooks stay tight, actionable, and verifiable.
- **Evidence over vibes:** Work does not finish until a real check runs and passes.
- **Portable across runtimes:** One skill source installs cleanly into Pi, Claude Code, OpenCode, Codex, and Antigravity.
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

IDGAS ships with 10 playbooks under `skills/idgas/playbooks/`:

| Playbook | Purpose |
| :--- | :--- |
| `sprint` | Time-boxed multi-step execution from scoped plan to verified diff |
| `feature` | End-to-end feature delivery with minimal blast radius |
| `bug-fix` | Reproduce, isolate root cause, apply minimal fix, verify |
| `refactor` | Behavior-preserving structural cleanup with tests as guardrails |
| `arena` | Run competing approaches or models and pick the winner on evidence |
| `swarm` | Parallel coverage across independent slices with bounded worker briefs |
| `autopilot` | Unattended multi-task, multi-wave DAG execution with escalation and cleanup |
| `panel-review` | Parallel multi-angle review of a diff before shipping |
| `handoff` | Distill state, modified paths, and next steps into a clean transfer |
| `drop` | Final release gate before commit/PR (cleanup, hygiene, scan, HITL) |

## Supporting Skills

- `explain` — Read-only architecture and reuse lookup before editing an existing codebase.
- `fix-rules` — Audit recurring mistakes and encode enforcement into types, lint rules, tests, or gates.

## Pluggable Backend Primitives

IDGAS models execution around four minimal primitives in `src/backend/`:

- `spawn` — launch a task inline or in an isolated git worktree
- `gate` — enforce a pass/fail check before advancing
- `handoff` — transfer distilled context and next steps
- `drop` — terminate or discard a stalled attempt

IDGAS ships with two built-in backends and no external orchestrator dependency:

- `inline` (default): single-session execution with zero external tools
- `native-worktree`: isolated `git worktree` backend with built-in orchestration runtime in `src/orchestrator/` (BRIEF/STATUS/INBOX/REPORT channels, task store, and fresh-worker escalation)

See [tracker integration](integrations/tracker/README.md) for optional runtime connections.

## Harness Adapters

| Runtime | ID | Command Style | Subagents | Worktrees | Manifest |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Pi Coding Agent | `pi` | `slash-skill` | Yes | Yes | [adapter.json](adapters/pi/adapter.json) |
| Claude Code | `claude-code` | `slash-command` | Yes | Yes | [adapter.json](adapters/claude-code/adapter.json) |
| OpenCode | `opencode` | `slash-skill` | Yes | Yes | [adapter.json](adapters/opencode/adapter.json) |
| Codex CLI | `codex` | `prompt-skill` | No | Yes | [adapter.json](adapters/codex/adapter.json) |
| Antigravity (agy) | `antigravity` | `slash-skill` | Yes | Yes | [adapter.json](adapters/antigravity/adapter.json) |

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
