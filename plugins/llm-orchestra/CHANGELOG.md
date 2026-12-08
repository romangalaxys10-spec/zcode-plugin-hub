# Changelog

## 0.3.0 — 2026-12-08

- Role routing: planner / coder / reviewer (+ qa, architect)
- ICM Pipeline (`/icm`), gen-ui-form (`/form`, `/qa`), `route-icm-swarm`
- `orchestra_form` surface: swarm | qa | fable | smart | generic
- ICM path safety: project folders under Documents allowed; /etc, /tmp, home root refused; realpath of missing tails no longer collapses onto the parent
- API retry on 429/5xx; max_tokens passthrough
- 14 unit tests; smoke covers ICM init / refuse-root
- Reviewer suggest prefers a different family than coder
