---
description: Show or change which model plans, codes, and reviews
---

Use the llm-orchestra skill, config path only.

If $ARGUMENTS is empty: call `orchestra_config`, show roles in a short table (role → model), config file path, and the `/orchestra-config planner <model>` form.

If $ARGUMENTS looks like `<role> <model id>`: call `orchestra_config` with `set.roles.<role> = <model id>` and confirm the new binding.

If $ARGUMENTS is `suggest` or `auto`: ListModels → `orchestra_suggest` → `orchestra_config` set.

Never print API keys. Never invent model ids; take them from ListModels or the user.
