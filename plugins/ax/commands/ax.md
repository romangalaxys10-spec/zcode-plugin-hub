---
description: AX doctor, then create / resume / ssh / local-start guidance
allowed-tools: Read, Bash
argument-hint: [doctor | local | create | ssh | yaml]
---
Invoke the `ax` skill with this input: **$ARGUMENTS**

Empty or `doctor`: run
`python3 /Users/d/.zcode/skills/ax/scripts/doctor.py` and walk the FIX rows.
Do not start `ax local start` unless docker is present and the user asked.
