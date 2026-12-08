# Swarm

Parallel fan-out refactoring: each slice runs in its own git worktree, gets its
own agent, and only test-verified branches merge, one at a time.

## Why

Large mechanical refactors are slow one-agent and unsafe many-agents-on-one-
checkout. Worktree isolation gives parallelism without interleaved edits, and
the merge gate keeps a broken slice from poisoning the branch.

## How it works

| Step | What happens |
|------|--------------|
| Primary engine | Swarmstorm (orchestrate/swarm/swarm-board) proposes the run, workers take tasks, verifiers test the result |
| Partition | Slices of one file or module each; same-file collisions refuse the run |
| Isolate | One worktree and one fresh subagent per slice, max 4 concurrent |
| Verify | Each slice's tests run in its worktree; failures quarantine the branch |
| Merge | Sequential merges with a full test run after each |

## Install

1. Clone or download this repo to a folder.
2. In ZCode: Plugin Marketplace, Add, Add Plugin Marketplace, paste that folder path.
3. Install *Swarm*.

## Try it

```
/swarm rename the util->helpers module across all slices
```

Expected: N worktrees, N agents, a merge log with a test run between each
merge, and quarantine refs for any slice that failed.

## Honest limits

It cannot make overlapping edits parallel. If your refactor needs two agents
editing one file, that slice is one slice.


<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>


## License

MIT.
