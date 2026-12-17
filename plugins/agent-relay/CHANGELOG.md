# Changelog

## 0.1.0 - 2026-12-03

- Initial release: `detect` for claude, codex, opencode, agy using the AntiGem AgentLocator candidate paths (env, well-known home paths, PATH), with 8s `--version` probes.
- `ask`: one-shot prompt relay to claude (`-p` + JSON output parse), codex (`exec`, with `codex-fast` fallback), or opencode (`run`), with `--cwd`, `--timeout`, `--model`.
- `run`: raw passthrough of args after `--`.
- Antigravity is detect-and-version only; the hub gRPC chat path is out of scope and `ask` says so (exit 2).
