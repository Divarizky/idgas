# Generic Issue Tracker Integration (Optional)

IDGAS does not hardcode any issue tracker, workspace ID, or personal credential. You can connect any tracker (GitHub Issues, Linear, Jira, Notion, or a local markdown backlog) using the generic contract below.

## Minimal Contract

| Operation | Input | Output |
| :--- | :--- | :--- |
| `getTask` | `{ id }` | `{ id, title, status, url, body, labels }` |
| `updateStatus` | `{ id, status, note? }` | `{ ok, id, status }` |
| `postSummary` | `{ id, summary, evidence }` | `{ ok, id, commentUrl? }` |
| `createFollowUp` | `{ parentId?, title, body, labels? }` | `{ ok, id, url? }` |

## Conventions

- Keep tracker identifiers and API tokens in environment variables or your runtime secret store, never inside repo files.
- Map IDGAS playbooks cleanly:
  - `feature` / `bug-fix` / `refactor` -> move task to in-progress on start, attach verification output on completion.
  - `handoff` -> post a short next-step note with modified paths and open blockers.
  - `drop` -> record why the attempt was aborted before starting a fresh branch.
- Leave tracker integration disabled if your workflow only needs git commits and local markdown notes.
