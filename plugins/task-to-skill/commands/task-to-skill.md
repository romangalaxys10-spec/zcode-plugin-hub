---
description: Save the just-finished task as a reusable ZCode skill
allowed-tools: Read, Write, Bash, Edit, Glob
argument-hint: [skill-name]
---

Invoke the `task-to-skill` skill with this input: **$ARGUMENTS**

If $ARGUMENTS names a skill, use it as the kebab-case name; otherwise pick
one from the task. Capture what actually worked in this session, verify each
procedure step against the session's runs, and only write the SKILL.md after
the user agrees. Never auto-run: the user must approve before anything is
saved.
