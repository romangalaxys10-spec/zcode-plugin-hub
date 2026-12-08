# Swarm

<p align="center">
  <img alt="swarmstorm" src="https://img.shields.io/badge/engine-Swarmstorm%202.4.74-8b5cf6" />
  <img alt="fallback" src="https://img.shields.io/badge/fallback-worktree%20partition-grey" />
</p>

**`/swarm` is a crew, not a for-loop.** Swarmstorm proposes seats, workers claim files, a merge lock lets one through at a time, verifiers walk the running app.

```mermaid
flowchart TB
    You[/swarm task/] --> Form[Generative form: who plans, who codes, who QA]
    Form --> Propose["Orchestrator: seats + protocol<br/>Go, or adjust?"]
    Propose -->|go| W[Workers in worktrees]
    W -- same file? --> Lock[They settle it on the board]
    W --> M[Merge, one at a time]
    M --> V[Verifier: VERDICT PASS / FAIL]
    V -- FAIL --> W
    V -- PASS --> You2([one branch, reviewed])
```

Board CLI missing? The old worktree partition still runs: non-overlapping slices, one agent each, verified merge. Refuses two tasks on the same file.

`/orchestrate` for protocols: build-verify, brainstorm, debate, council, red-team.

Unofficial packaging of [Ovich/swarmstorm](https://github.com/Ovich/swarmstorm) (MIT).
