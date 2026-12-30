# the-orchest Integration (Optional)

IDGAS runs standalone with the `inline` backend. When you need isolated git worktrees, parallel worker dispatch, or structured decision logging, you can connect IDGAS to `the-orchest` as an optional runtime.

## What `the-orchest` Adds

- **Worktree-isolated `spawn`**: Run each worker on its own branch and working tree without colliding edits.
- **Fresh-worker escalation**: When a worker stalls or repeats the same failure, spawn a clean worker with only the distilled handoff context instead of dragging a polluted conversation forward.
- **Parallel survey panel**: Dispatch multiple reviewers (different angles or models) in parallel against the same diff and aggregate findings in one pass.
- **`DECISIONS.tsv` ledger**: Record architecture choices, gate outcomes, and trade-offs as append-only tab-separated rows for fast inspection across sessions.

## Enabling the Backend

Pass `orchest` to the backend factory:

```js
import { createBackend } from "../../src/backend/index.mjs";

const backend = createBackend("orchest");
const availability = await backend.probe();
if (!availability.available) {
  console.warn("the-orchest CLI not found; falling back to inline.");
}
```

If `the-orchest` is not installed on `PATH`, the adapter stays **gracefully unavailable** and reports `{ ok: false, reason: "the-orchest CLI not found" }` instead of crashing the session.

## Recommended Workflow

1. Use `gate` to validate prerequisites before dispatching workers.
2. Call `spawn` for isolated implementation or survey tasks.
3. On repeated failure, `drop` the stuck worker and re-`spawn` a fresh worker with a tight brief.
4. Use `handoff` to write a concise summary and append key choices to `DECISIONS.tsv`.
