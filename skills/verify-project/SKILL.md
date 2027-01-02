---
name: verify-project
description: Scaffold a project-local verification skill and compact feature map so agents can run real checks without guessing commands or architecture.
---

# /verify-project

Inspect the current repo and scaffold a minimal, project-local verification skill plus a compact feature map.

## Steps

1. **Discover Real Commands**
   - Read package manifests, build configs, and CI workflows (`package.json`, `Makefile`, `pyproject.toml`, `Cargo.toml`, `.github/workflows/*`, etc.).
   - Extract the real commands for: install, lint, typecheck, unit test, integration test, and build.
   - Do not guess or invent commands.
2. **Smoke-Check One Command**
   - Run the fastest available check (e.g., lint or targeted test) to confirm the environment works, and record exact observed output.
3. **Scaffold Compact Feature Map**
   - Map top-level directories/modules to their single-line responsibility and primary entrypoint.
   - Keep the map compact (`<=40` lines).
4. **Write Project-Local Verification Skill**
   - Create a local skill file (e.g., `.idgas/verify.md` or project skills path) containing:
     - Exact check commands (fast vs. full).
     - Compact feature map.
     - High-risk paths that should trigger `panel-review.md`.
     - Finding labels: `PRESENT_BEHAVIOR_UNVERIFIED` (code exists and is wired, behavior not yet tested) and `coincidental_reliance` (passes by coincidence).
5. **Verify Output**
   - Ensure no secrets, absolute personal paths, or stale placeholder commands are written.
