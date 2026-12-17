---
description: Fast-path a hot operation (one bash call, one line back, escalation to smart for real reasoning)
allowed-tools: Read, Bash
argument-hint: <operation>
---
Invoke the `fast-mode` skill with this input: **$ARGUMENTS**

One bash call, one line back carrying ok/exit. If the operation needs real
reasoning (architecture, concurrency, security), say one line and hand it to
the smart loop instead.
