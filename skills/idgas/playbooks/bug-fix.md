# Playbook: Bug Fix

**Use when:** Failing test, regression, crash, or incorrect runtime behavior.

## 6-Phase Flow

1. **Repro**
   - Capture the exact failure command, input, and observed output.
   - Do not edit production code before reproducing.
2. **Minimise**
   - Strip away unrelated setup until you have the smallest failing case.
   - **Build the Lever:** If reproduction takes `>3` manual steps, write a minimal script or automated test harness first.
3. **Isolate Root Cause**
   - Classify `bug_class`: `bohrbug` (deterministic), `heisenbug-mandelbug` (timing/state-dependent), or `concurrency` (race/deadlock/ordering).
   - Trace from observed failure to the exact line and invariant violated.
   - **Eliminated (append-only):** Record each ruled-out `{ hypothesis, evidence }` in `HANDOFF.json`'s `eliminated` array so fresh workers do not repeat dead ends.
   - **Attack the Premise:** After `2` failed fix attempts, stop patching. Challenge your core assumption about the cause, re-read the call path from first principles, and verify state directly.
4. **Fix**
   - Apply the minimal root-cause fix. Do not mask symptoms with broad catches or fallbacks.
5. **Regression Test**
   - Add or update a test that fails before the fix and passes after.
   - Re-run the original repro command plus affected test suite.
6. **Drop** (`drop`)
   - Execute `playbooks/drop.md`.

## Exit Criteria

- Root cause verified and stated in one sentence.
- Regression test fails without fix and passes with fix.
- No speculative workarounds left behind.
