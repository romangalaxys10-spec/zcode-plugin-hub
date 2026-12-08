---
description: Run the LLM Orchestra plan → code → review pipeline on a task
---

Use the llm-orchestra skill.

Task: $ARGUMENTS

Follow the skill exactly. First-run setup if unconfigured. Then plan → code → review with the bound models. Never invent a phase reply. Report which model did what, the reviewer VERDICT, and files changed.
