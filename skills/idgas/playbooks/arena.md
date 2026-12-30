# Playbook: Arena

**Use when:** Divergent design space with `>=2` plausible approaches and non-obvious tradeoffs.

## Steps

1. **Frame the Contest**
   - Define the evaluation criteria (correctness, complexity, latency, maintainability, blast radius).
   - Pick `N` (`2–3`) distinct approaches.
2. **Parallel Prototypes** (`spawn`)
   - Spawn `N` isolated workers, each implementing one approach against the same interface/contract.
   - Every worker must read `skills/idgas/worker.md`.
   - Cap prototypes to minimal runnable slices with a shared check command.
3. **Log Tradeoffs**
   - Record each approach, measured results, and tradeoffs in `DECISIONS.tsv` via `decision-log.mjs`.
   - Compare strictly on observed outputs and diff size.
4. **Pick Winner**
   - Select the simplest approach that meets all criteria.
   - In `interactive` mode, present the comparison table and confirm the winner.
   - Discard losing prototype artifacts cleanly.
5. **Drop** (`drop`)
   - Execute `playbooks/drop.md` on the winning implementation.

## Exit Criteria

- `N` approaches compared against the same check.
- Decision logged in `DECISIONS.tsv` via `decision-log.mjs`.
- Losing artifacts removed; winner passes `drop.md`.
