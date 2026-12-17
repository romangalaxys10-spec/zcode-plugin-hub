---
name: dep-pin
description: Dependency honesty gate - verify declared npm/Python packages exist in their registries before committing
allowed-tools: Read, Bash, Write, Grep, Glob
argument-hint: [project path] [--registry npm|pypi|all] [--strict]
---

Invoke the `dep-pin` skill with this input: **$ARGUMENTS**

Run `python3 scripts/dep_check.py <path>` (path defaults to the current
project directory). Show the package / declared / latest / status table.
Then fix every `unknown` and `version-missing` row (correct or remove the
dependency in its manifest), re-run the check, and only report success when
the exit code is 0. Use Grep/Glob to locate the manifest that declares a red
row before editing it with Write. Pass through `--registry` and `--strict`
when the user asks for them.

If the exit code is 2 (no manifests found), say so and ask which directory
to scan. If any row is `offline`, say the run was inconclusive, not clean.
