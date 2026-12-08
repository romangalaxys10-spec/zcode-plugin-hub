# Skills layout

Flat `<name>/SKILL.md` folders are the ZCode entries. ZCode scans one level of
`skills/` for those files.

Nested category directories (`architecture/`, `ui/`, `project/`, `plan/`,
`execute/`, `verify/`, `review/`, `workbench/`, `companions/`, `help/`,
`alignment/`, `guides/`) are the upstream Swarmstorm structure (Claude Code,
Codex, Cursor). They are kept so those references and imports do not break.
Do not mass-delete them.

If a name exists both flat and nested, the flat `skills/<name>/SKILL.md` is
what ZCode loads.
