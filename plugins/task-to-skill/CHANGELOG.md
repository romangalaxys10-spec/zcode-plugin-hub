# Changelog

## 0.1.0 - 2026-11-02

- Initial release: offer-to-capture workflow for turning finished nontrivial tasks into reusable skills.
- `scaffold_skill.py` stdlib helper: writes the SKILL.md skeleton with frontmatter and Goal/Procedure/Gotchas/Parameters sections, refuses to overwrite without `--force`, prints the file path.
- Verification gate: procedure commands must trace back to successful runs in the session; referenced paths must exist.
