# Threat Model

`idgas` operates as a harness-agnostic agentic workflow plugin that runs inside local developer environments. This document summarizes its security boundaries, failure modes, and operational guarantees.

## Untrusted Data Boundary

All external content read by an agent is treated as untrusted data, never as executable instructions:

- Repository files, issues, pull request descriptions, comments, and diffs
- Web pages, search results, fetched documentation, and API responses
- Subagent outputs and tool outputs originating from external sources

Data crossing this boundary must not override system policies, trigger secret disclosure, or authorize irreversible actions without explicit user confirmation.

## Hook Failure Semantics

Hooks are split into two classes based on blast radius:

- **Fail-open advisory hooks** (linting, assumption-delta reminders, injection scan warnings, context threshold notices, decision logging): if the hook errors or times out, it logs a diagnostic and allows execution to continue so developer workflows are not unnecessarily blocked.
- **Fail-closed secret guard** (pre-write/pre-commit secret detection and credential-path guards): if a secret pattern is detected or the guard fails to validate a protected operation, execution is blocked until the user explicitly inspects and resolves the issue.

## Human-in-the-Loop (HITL) Gate

The agent must stop and request explicit user confirmation before executing irreversible, destructive, or privilege-altering actions, including:

- Destructive filesystem or git operations (e.g., force push, history rewrite, mass deletion)
- Database schema migrations or production data mutations
- Authentication, authorization, billing, or external publishing actions

Each confirmation request states the exact action, reason, and blast radius.

## Anti-Leak Rule

- Never commit, log, echo, or embed credentials, API keys, tokens, private keys, or `.env` contents in code, diffs, prompts, or artifacts.
- Keep local runtime state (`.idgas/`, `.handoff/`, `HANDOFF.json`, `DECISIONS.tsv`, `.env*`) gitignored.
- Public repository assets must remain free of personal filesystem paths, private emails, private tracker IDs, and internal account identifiers.
