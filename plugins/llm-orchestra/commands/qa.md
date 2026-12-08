---
description: QA a change with the generative form, then reviewer + validate-delivery
---

Use the `gen-ui-form` skill with surface `qa`, then the `validate-delivery` / `ship-audit` / reviewer path.

Target: $ARGUMENTS

1. ListModels → `orchestra_form` (surface qa) → AskUserQuestion.
2. Apply bindings. Reviewer is the lead.
3. Collect the diff / running app.
4. Reviewer model issues `VERDICT: PASS` or `FAIL` (blockers first).
5. Execution checks still run. Do not invent a verdict.
