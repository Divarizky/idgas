---
name: idgas-help
description: Onboarding helper that helps users choose the right idgas playbook and execution policy, then hands back a ready-to-run /idgas prompt.
---

# /idgas-help

Help the user pick the right playbook fast and return a single ready-to-run prompt.

## Steps

1. **Classify the Request**
   - Ask at most 2 concise questions if the request is ambiguous (blast radius, behavior change vs. structure vs. bug vs. design options).
   - Map to the exact playbook using `skills/idgas/SKILL.md`:
     - Low risk, `<50 LOC` -> `sprint`
     - New multi-file behavior -> `feature`
     - Failing test / defect -> `bug-fix`
     - No behavior change -> `refactor`
     - Competing designs -> `arena`
     - High risk (auth/security/schema/billing) -> `panel-review`
     - Context full / pause -> `handoff`
     - Ready to merge -> `drop`
2. **Recommend `executionPolicy`**
   - `interactive` if design choices or requirements are still open.
   - `autonomous` if spec and verification bar are clear.
3. **Hand Back Ready Prompt**
   - Return a copy-pasteable `/idgas` prompt containing: playbook, `executionPolicy`, exact goal, target paths (if known), and verification bar.
   - Keep the entire response under 20 lines.
