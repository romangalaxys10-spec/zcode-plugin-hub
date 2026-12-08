---
name: verse
description: |
  VERSE (Verified Self-Evolving Optimizer): Evidence-based root-cause diagnosis,
  hypothesis verification, and harness self-evolution based on arXiv:2610.02616.
  Enforces empirical validation (replay, ablate, substitute, fix_probe) over model speculation.
  ALWAYS-ON for harness changes and failure diagnosis: claims live in the evidence
  ledger (~/.verse/claims.jsonl), harness edits land only through before/after gates.
---

# VERSE: Verified Self-Evolving Optimizer

Based on the verified optimizer architecture (Wang et al., Oct 2026, arXiv:2610.02616).
Applies empirical verification and evidence contracts to all agent reasoning, debugging,
and harness evolution tasks.

---

## Core Paradigm

Traditional agents speculate on failure causes and produce hallucinated fixes.
VERSE enforces that **a root-cause claim either carries empirical experiment records or it is strictly labeled a hypothesis**:

1. **[HYPOTHESIS]**: An unproven diagnosis without execution records. Never commit fixes based solely on hypotheses.
2. **[VERIFIED]**: An assertion supported by concrete execution experiments (replay, ablation, counterfactual check) with 0 refuting runs.
3. **[REFUTED]**: An assertion directly tested and disproven by empirical evidence.

---

## The 4 Verification Primitives

When diagnosing any coding bug, architecture failure, or harness optimization:

1. **Replay (`replay`)**:
   - Re-run the recorded trajectory or failed commands to confirm exact reproducibility before touching code.
2. **Ablate (`ablate`)**:
   - Selectively isolate suspected buggy steps, parameters, or lines to verify if removing them flips the failure state (0 -> 1).
3. **Substitute (`substitute`)**:
   - Swap the suspected component with a minimal clean stub or baseline to isolate the true fault boundary.
4. **Fix Probe (`fix_probe`)**:
   - Run the candidate fix against targeted regression probes *before* declaring completion.

---

## Two-Level Evolution Loop

When evolving prompts, agents, or multi-step workflows:

* **Inner Loop (Task Execution)**:
  - Run the task under draft edits.
  - Record execution artifacts, exit codes, and output diffs.
  - Produce claims backed by verifiable experiment data.

* **Outer Loop (Meta-Evolution / Self-Teacher)**:
  - After task completion, review the run trajectory.
  - Update persistent workspace notes, prompt refinements, and tool contracts.
  - Prune dead assumptions and lock in proven patterns.

---

## Evidence Ledger (mechanical status)

The evidence data model is vendored verbatim from wzekai/VERSE (MIT,
`scripts/claims.py`); status is derived from recorded data, never from
confidence. Every claim and experiment record goes through the ledger:

```bash
LEDGER=~/.zcode/skills/verse/scripts/ledger.py
python3 $LEDGER add "patch-watch misses v12-v19 scripts" --tag area=patch-watch   # -> id, [HYPOTHESIS]
python3 $LEDGER evidence v-1a2b3c4d --kind replay \
  --setup "ran patch-watch.sh twice" --outcome "v12-v19 not reapplied" --verdict supports
python3 $LEDGER list [--status VERIFIED|HYPOTHESIS|REFUTED]
python3 $LEDGER stats
```

Store: `$VERSE_HOME/claims.jsonl` (default `~/.verse/claims.jsonl`),
append-only, flock-guarded, atomic rewrites. Experiment records must state
what was actually executed and what actually happened; "it seems like" is
not a record. `[REFUTED]` beats `[VERIFIED]`; both beat `[HYPOTHESIS]`.

Local source clone (research pipeline, not installed):
`~/Documents/Projects/VERSE`.

## Gates for harness edits (val_net_improve, adapted)

Any edit to the harness (AGENTS.md cards, skills, hooks, scripts, configs)
lands only through a gate:

1. Name the gate before editing: which runnable check proves the edit works
   and breaks nothing (test suite, lint, functional command)?
2. Run it before the edit and after; record both outcomes as evidence on
   the claim that motivated the edit.
3. Keep iff net improvement (fixed > regressed). Otherwise revert the edit
   and mark the claim `[REFUTED]`.
4. No gate exists? Write a minimal runnable one first.

## Reporting rule

Unverified diagnoses are labeled `[HYPOTHESIS]` in every report to the
user. Presenting a hypothesis as fact is the failure mode this skill
exists to prevent.

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.

## Generative UI form

Before any multi-model, multi-seat, or pipeline run, show the `gen-ui-form` skill: ListModels → `orchestra_form` (surface `smart`) → AskUserQuestion → `orchestra_config`. Skip in `/fast` and on trivial one-file tasks. Missing tools: locked split in `~/.llm-orchestra/config.json`.
