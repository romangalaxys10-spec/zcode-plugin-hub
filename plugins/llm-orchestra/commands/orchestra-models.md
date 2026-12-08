---
description: List host models and a suggested planner/coder/reviewer split
---

Use the llm-orchestra skill.

1. Call ListModels.
2. Call `orchestra_suggest` with that text.
3. Show a short table: role, suggested id, family. Note the current bindings from `orchestra_config`.
4. To apply: `/orchestra-config suggest` or `/orchestra-config <role> <id>`.
