---
description: Show the generative UI form to set goals and pick planner/coder/reviewer
---

Use the llm-orchestra skill.

1. ListModels.
2. `orchestra_form` with that text and $ARGUMENTS as the task.
3. AskUserQuestion with the returned questions.
4. Apply picks with `orchestra_config`. Confirm the new bindings in one line each.
