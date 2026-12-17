---
description: Queue or resolve something that needs a human (approvals, questions)
allowed-tools: Bash, Read
argument-hint: "question for me" | list | resolve <id> allow|deny|answer TEXT
---

Invoke the `attention-inbox` skill with this input: **$ARGUMENTS**

Empty args: `list` pending items. A sentence that is a decision ("allow the
force push") resolves the matching pending item.
