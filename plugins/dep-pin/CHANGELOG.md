# Changelog

## 0.1.0 - 2026-10-29

- Initial release: scans package.json, requirements.txt, and pyproject.toml declarations across a project.
- Live registry verification (registry.npmjs.org, pypi.org) via urllib with polite per-package pacing.
- Status table: unknown (hallucinated name), version-missing (hallucinated pin), pinned-old, ok, unversioned, offline, plus deprecated tags.
- Nonzero exit when any package or exact pin does not exist in its registry.
