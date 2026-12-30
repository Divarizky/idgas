# Adapter Specification

Each supported agent runtime is declared under `adapters/<runtime>/adapter.json`. This file provides a declarative contract that allows `idgas` scripts and installers to integrate consistently across harnesses without hardcoding runtime-specific logic.

## Schema

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `id` | `string` | Yes | Unique lowercase identifier for the runtime (must match the directory name under `adapters/`). |
| `displayName` | `string` | Yes | Human-readable runtime name shown in CLI output and docs. |
| `configHome` | `string` | Yes | Relative or home-scoped base directory for the runtime's configuration (e.g. `~/.claude`). |
| `skillsDir` | `string` | Yes | Directory under `configHome` where skills are installed. |
| `hooksDir` | `string` | Yes | Directory under `configHome` where hooks are installed. |
| `commandStyle` | `string` | Yes | Command invocation style expected by the runtime (e.g. `slash`, `skill`, `cli`). |
| `hookDialect` | `string` | Yes | Hook event/payload format used by the runtime (e.g. `claude-json`, `pi-ts`, `none`). |
| `supportsSubagents` | `boolean` | Yes | Whether the runtime natively supports delegating tasks to subagents. |
| `supportsWorktrees` | `boolean` | Yes | Whether the runtime natively supports isolated git worktree execution. |

## Example

```json
{
  "id": "example-runtime",
  "displayName": "Example Runtime",
  "configHome": "~/.example",
  "skillsDir": "skills",
  "hooksDir": "hooks",
  "commandStyle": "slash",
  "hookDialect": "json-stdin",
  "supportsSubagents": true,
  "supportsWorktrees": true
}
```

## Constraints

- `id` must match the parent folder name `adapters/<id>/`.
- Paths in `configHome`, `skillsDir`, and `hooksDir` must be portable (no personal absolute paths such as `/home/<user>` or `/Users/<user>`).
- Optional runtime-specific metadata may be added as extra fields, but installers must not require undocumented fields to operate.
