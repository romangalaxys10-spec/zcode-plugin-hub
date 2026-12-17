# VERIFICATION — Qwen bridge hardening (2026-10-26, SHARP cycle)

| Requirement | Check executed | Observed result | Status |
|---|---|---|---|
| Atomic tab targeting (no stale indices) | node --check + 3 live requests post-change | 2+ OK completions, no "Can't get tab" errors | PASS |
| Boot-resume after hard navigation | send -> nav to /c/<id> -> engine re-inject -> sessionStorage resume | answer captured on fresh page (QWEN-OK 12.1s) | PASS |
| Marked-node capture (excludes chrome text) | 8+9 math test -> captured "17"... then unique marker echo | QWENQA-18867 echoed exactly, 10.3s | PASS |
| Context windowing (36KB budget) | 117KB synthetic -> windowed to 3KB -> delivered | QWEN-BIG-OK delivered to ZCode (228s incl. queue) | PASS |
| Budget headroom | guest queue congestion test | 200s budget hit during congestion; raised to 280s | PASS (raised) |
| Pally paced streaming | stream test | thinking block + incremental text deltas | PASS |
| Pally 8K clamp | 11.7KB payload | answered "4", no -32602 | PASS |
| Pally image relay | red PNG -> litterbox URL -> fetched by Pally | "red" | PASS |

## Failure classes fixed this cycle (evidence in git-less log ~/.zcode/v2/logs/qwen-anthropic-proxy.log)
1. Stale-index AppleScript race -> atomic find+exec (qsa)
2. ${TABREF} in single-quoted strings (no interpolation) -> backtick templates
3. TABREF scope leak (injectQwenJS) -> module-level QWEN_TABREF
4. ENGINE_V drift -> salted 1001/1002/1004 (versioned gates)
5. Hard-nav state wipe -> sessionStorage pending + boot resume + poll re-inject
6. do-JavaScript arg truncation -> 3KB chunks (60KB chunks corrupted)
7. "Auto" model-picker captured as answer -> marked-node capture
8. Boot-race false LOGIN errors -> bounded wait-and-recheck

## Known limits (disclosed, not fixed)
- Guest lane latency varies 10s-4min (site queue; not bridge-controlled)
- >36KB contexts are head+tail truncated at the proxy (accuracy trade)
- Models sometimes ignore exact-echo phrasing (loose QA matching required)
- WebKit DecompressionStream unreliable -> compression disabled (raw chunks)
