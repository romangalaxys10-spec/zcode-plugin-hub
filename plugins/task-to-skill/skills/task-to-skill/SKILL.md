---
name: task-to-skill
description: "Turn a just-finished nontrivial task into a reusable ZCode skill. Use at the end of any session where real work was done (a fix that needed trial and error, a migration, a build/publish pipeline, a data pipeline, an infrastructure setup) and the same work is likely to repeat. Triggers: user says 'save this as a skill', 'make this reusable', 'turn that into a skill'; or the agent offers it after a nontrivial task completes. Never run without the user agreeing."
---

# Task to Skill

Capture a finished task as a runnable skill so the next session can redo it in
minutes. The skill records what WORKED in this session, not the original plan.

## When to offer

Offer to capture when a task meets all three:

1. Nontrivial: more than ~3 commands or one file edit, or it involved a dead
   end that had to be worked around.
2. Repeatable: someone (usually the user) is likely to run it again, on a
   sibling repo, a new machine, or a weekly basis.
3. Complete: the task actually finished and was verified, not left half-done.

Offer in one line, never auto-run: "Want me to save that as a skill?" If the
user says no, move on. If they say yes, follow the procedure below.

## Hard rules

- Capture what WORKED, not the plan. If step 4 of the original approach failed
  and step 4b is what fixed it, the skill records step 4b.
- Every command in the Procedure section must be one that actually ran
  successfully in this session. No invented steps, no guessed flags. If a step
  was done by hand or by the user, say so in the step text ("run by hand, not
  scriptable yet") instead of fabricating a command.
- Cite evidence: the Procedure references real files, real commands, and the
  real output that proved it worked.
- Never put secrets into the SKILL.md: no API keys, no passwords, no tokens,
  no raw auth headers. Refer to env var names or local file paths only.
- Refuse to overwrite an existing skill without explicit user confirmation.

## Procedure

### 1. CAPTURE

Gather four things from the session transcript before writing anything:

- Goal: the one-line outcome the task delivered.
- Final working procedure: the exact commands and file changes, in the order
  that produced the working result. Include flags, paths, and the commands in
  their full form, not abbreviated. Note which commands were run by the agent
  and which by the user.
- Gotchas: what was tried and failed, and why. Each gotcha names the failed
  attempt and the fix that beat it. If there were none, write "None hit in
  this run."
- Parameters: what would vary next time (repo path, branch, version, date,
  the target API). These become the skill's input list.

### 2. SCAFFOLD

Run the scaffolder for the skeleton and frontmatter:

```bash
python3 scripts/scaffold_skill.py \
  --name <kebab-name> \
  --goal "<one-line goal>" \
  --params "<param1, param2>" \
  --dir "$HOME/.zcode/skills"
```

It creates `~/.zcode/skills/<kebab-name>/SKILL.md` with valid frontmatter
(name, description) and the Goal / Procedure / Gotchas / Parameters sections
prefilled from the args, and prints the file path. If the skill already
exists it exits 1 with an error unless `--force` is passed; only pass
`--force` after the user explicitly agrees to replace the old copy.

Then fill the sections with the captured content:

- Goal: the outcome, one or two sentences.
- Description frontmatter: rewrite it to state WHEN to use the skill, not
  what it is. Add trigger phrases a future agent would hear.
- Procedure: numbered, concrete steps with full commands in fenced blocks.
  Each step names what it produces and how to confirm it worked.
- Gotchas: bullet list, one per dead end, failed attempt first, fix second.
- Parameters: the varying inputs, each with its type and the default used
  this run.

### 3. VERIFY

Two checks, both must pass before reporting success:

- Command provenance: walk the Procedure steps. For every command in a fenced
  block, confirm it appears in this session's tool calls and returned success.
  Any step that cannot be traced back to a run in this session gets the label
  "unverified, run manually first" or is cut.
- Reference audit (skill-curator style): list every file path, directory, and
  script the SKILL.md references and check each one exists with
  `test -e <path>` (or Read/Glob for in-repo paths). Fix or drop the
  references that fail. The scaffolder's own script path is already covered by
  the fact that step 2 ran.

### 4. REPORT

State, in a few lines:

- Where the skill was saved (the printed path).
- How to invoke it: it is picked up automatically by ZCode; say its name,
  e.g. "run the git-story skill", or invoke it by name in a new session.
- The one gotcha most likely to bite next time.

## Honest limits

This skill captures a single run. It does not test the SKILL.md in a clean
session, and it cannot verify that a future agent will follow it verbatim.
The provenance check only guarantees steps ran in THIS session on THIS
machine; paths that are machine-specific get called out in Parameters so the
next run adapts them.

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.

## Generative UI form

Before any multi-model, multi-seat, or pipeline run, show the `gen-ui-form` skill: ListModels → `orchestra_form` (surface `smart`) → AskUserQuestion → `orchestra_config`. Skip in `/fast` and on trivial one-file tasks. Missing tools: locked split in `~/.llm-orchestra/config.json`.
