---
name: dep-pin
description: Dependency honesty gate. Run before committing new imports or dependencies to verify that every declared package actually exists in its registry (npm / PyPI), fetch the latest version, compare it with the pinned or declared version, and flag hallucinated or deprecated packages. Use when a user adds dependencies, generates a requirements file, asks to audit pinned versions, or before any commit that touches package.json, requirements.txt, or pyproject.toml.
---

# dep-pin

Stop hallucinated dependencies before they hit CI. LLM-generated dependency
lists sometimes invent plausible-sounding package names or pin versions that
never shipped. This gate checks every entry against the live registry and
fails the build path (nonzero exit) when something does not exist.

## 1. Run the check

```bash
python3 scripts/dep_check.py <project_dir>
```

It scans `package.json`, `requirements.txt`, and `pyproject.toml` (recursively,
skipping `node_modules`, `.git`, virtualenvs), then for each dependency
fetches the registry (one request per package; a second request only to
confirm an exact pin) and prints a table:

```
package                  reg   declared      latest     status
react                    npm   ^18.2.0       19.1.0     pinned-old
requests                 pypi  ==2.31.0      2.32.3     ok
fake_pkg_xyz             pypi  ==1.0.0       -          unknown
```

Statuses:
- `unknown` - package name does not exist in the registry.
- `version-missing` - the exact pin (`==`) names a version the registry has no record of.
- `pinned-old` - the pin is not the latest (a warning, not a failure, unless `--strict`).
- `ok` / `range-ok` - pin matches or is a range that still includes latest.
- `unversioned` - declared without a version.
- `offline` - network failure; nothing was verified. Treat the whole run as inconclusive, not as green.
- `[deprecated]` tag - the registry marks the package as deprecated.

Exit codes: `0` clean, `1` gate failed (`unknown` or `version-missing`, plus
`pinned-old` when `--strict`), `2` no manifests found.

Flags: `--registry npm|pypi|all` to limit scope, `--json` for machine output,
`--strict`, `--sleep S` (default 0.2s between requests, kept polite).

## 2. Fix red rows, never ship them

For every `unknown` or `version-missing` row:
1. Identify where the dependency is declared (the `source` column in the JSON
   output).
2. Search the registry for the real name: `unknown` is usually a wrong or
   confusable name. Correct it if a real equivalent exists; delete the
   import and its declaration if the code does not need it.
3. For `version-missing`, replace the pin with the `latest` column value or
   the closest real release, and re-run the check.
4. Re-run until exit code is 0.

`pinned-old` rows are not blocking without `--strict`; list them for the user
and let them decide whether to bump.

## Guardrails

- Network access is required; rows marked `offline` are not verified and must
  not be reported as clean.
- The gate only reads the project and calls public registry endpoints
  (registry.npmjs.org, pypi.org). It never installs packages, never edits
  lockfiles, and the requests are deliberately sparse (at most two per
  package, with a sleep between).
- Python package names are normalized for lookup (PEP 503: case, dashes,
  dots); the declared spelling in the manifest is untouched by the check.
- It cannot verify that a *working* version satisfies the code's needs, only
  that the name and version exist. A real compatibility check still needs a
  test run.

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.
