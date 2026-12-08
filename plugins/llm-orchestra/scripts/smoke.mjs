#!/usr/bin/env node
/**
 * Smoke test: spawn the MCP server, handshake, list tools, exercise config /
 * suggest / pipeline / ask (unbound role). No network, no model calls.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), "orchestra-smoke-"));
process.env.ORCHESTRA_CONFIG_DIR = tmp;
process.env.ORCHESTRA_PLANNER = "";
process.env.ORCHESTRA_CODER = "";
process.env.ORCHESTRA_REVIEWER = "";
process.env.ORCHESTRA_QA = "";
process.env.ORCHESTRA_DISPATCH = "";

const child = spawn(process.execPath, [join(root, "mcp/server.mjs")], {
  env: process.env,
  stdio: ["pipe", "pipe", "pipe"],
});
let buf = "";
const replies = new Map();
child.stdout.on("data", (d) => {
  buf += d.toString();
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    try {
      const msg = JSON.parse(line);
      if (msg.id != null) replies.set(msg.id, msg);
    } catch {
      console.error("BAD_LINE", line.slice(0, 200));
    }
  }
});
child.stderr.on("data", (d) => process.stderr.write(d));

let nextId = 1;
function rpc(method, params) {
  const id = nextId++;
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  return id;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitReply(id, timeoutMs = 5000) {
  const t0 = Date.now();
  while (!replies.has(id)) {
    if (Date.now() - t0 > timeoutMs) throw new Error(`timeout waiting for id ${id}`);
    await sleep(20);
  }
  return replies.get(id);
}

const fail = [];
function check(name, cond, extra) {
  if (cond) console.log("PASS", name);
  else {
    console.log("FAIL", name, extra ?? "");
    fail.push(name);
  }
}

try {
  let id = rpc("initialize", { capabilities: {} });
  let res = await waitReply(id);
  check("initialize", res.result?.serverInfo?.name === "llm-orchestra", JSON.stringify(res.result));

  id = rpc("tools/list", {});
  res = await waitReply(id);
  const names = (res.result?.tools || []).map((t) => t.name);
  check(
    "tools/list",
    [
      "orchestra_config",
      "orchestra_suggest",
      "orchestra_pipeline",
      "orchestra_ask",
      "orchestra_log",
      "orchestra_providers",
      "orchestra_icm_init",
      "orchestra_icm_status",
      "orchestra_form",
    ].every((n) => names.includes(n)),
    names.join(","),
  );

  id = rpc("tools/call", { name: "orchestra_config", arguments: {} });
  res = await waitReply(id);
  const cfgText = res.result?.content?.[0]?.text || "{}";
  const cfg = JSON.parse(cfgText);
  check("config_unconfigured", cfg.configured === false, cfgText.slice(0, 200));

  const modelsText = [
    "account:zai-individual-coding-plan/GLM-5.4 — Z.AI Individual Coding Plan; levels: low,high,max (default max)",
    "account:zai-individual-coding-plan/GLM-5.3-Flash — Z.AI Individual Coding Plan; levels: low,high,max (default max)",
    "01239256-6c9c-48a7-85c7-747aef3f1cc0/whisper-1 — OpenAdapter; levels: disabled,enabled (default enabled)",
    "new-provider-4/stepfun-ai/step-5-preview — NVIDIA; levels: disabled (default disabled)",
    "new-provider-9/claude-sonnet-4-6 — Antigravity (AGY); levels: disabled,enabled (default enabled)",
    "83cde5a0-a748-4b1a-bd3a-6e1c1d4bab7d/gpt-5.6-terra — GPT LIVE; levels: none,low,medium,high,xhigh,max (default max)",
    "bigmodel-api-2/GLM-5.3-FlashX-legal — zCode Staff MAX Plab; levels: low,high,max (default max) [current]",
  ].join("\n");

  id = rpc("tools/call", { name: "orchestra_suggest", arguments: { models_text: modelsText } });
  res = await waitReply(id);
  const sug = JSON.parse(res.result?.content?.[0]?.text || "{}");
  check("suggest_ok", sug.ok === true, JSON.stringify(sug).slice(0, 300));
  check("suggest_planner_glm54", /GLM-5\.4/.test(sug.suggestion?.planner || ""), sug.suggestion?.planner);
  check("suggest_reviewer_not_coder_family", sug.families?.reviewer !== sug.families?.coder, JSON.stringify(sug.families));
  check("suggest_skips_whisper", !JSON.stringify(sug.suggestion).includes("whisper"), "");
  check("suggest_skips_disabled_only", !JSON.stringify(sug.suggestion).includes("step-5-preview"), "");

  id = rpc("tools/call", {
    name: "orchestra_config",
    arguments: { set: { roles: sug.suggestion } },
  });
  res = await waitReply(id);
  const setCfg = JSON.parse(res.result?.content?.[0]?.text || "{}");
  check("config_set", setCfg.configured === true, JSON.stringify(setCfg.config?.roles));
  check("config_set_planner", setCfg.config?.roles?.planner === sug.suggestion.planner, setCfg.config?.roles?.planner);

  id = rpc("tools/call", {
    name: "orchestra_pipeline",
    arguments: { task: "add a hello function", mode: "full" },
  });
  res = await waitReply(id);
  const pipe = JSON.parse(res.result?.content?.[0]?.text || "{}");
  check("pipeline_phases", (pipe.phases || []).map((p) => p.phase).join(",") === "plan,code,review", JSON.stringify(pipe.phases?.map((p) => p.phase)));
  check("pipeline_plan_prompt", /You are the PLANNER/.test(pipe.phases?.[0]?.prompt || ""), "");
  check("pipeline_unconfigured_blocked_was_not", Boolean(pipe.phases), "");

  id = rpc("tools/call", {
    name: "orchestra_pipeline",
    arguments: { task: "x", mode: "review", diff: "diff --git a b" },
  });
  res = await waitReply(id);
  const rev = JSON.parse(res.result?.content?.[0]?.text || "{}");
  check("pipeline_review_phase", rev.phases?.[0]?.phase === "review", "");
  check("review_prompt_verdict", /VERDICT: PASS/.test(rev.phases?.[0]?.prompt || ""), "");

  id = rpc("tools/call", {
    name: "orchestra_ask",
    arguments: { role: "coder", prompt: "hello" },
  });
  res = await waitReply(id);
  const ask = JSON.parse(res.result?.content?.[0]?.text || "{}");
  check("ask_session_envelope", ask.dispatch === "session" && Boolean(ask.prompt), JSON.stringify(ask).slice(0, 200));

  id = rpc("tools/call", {
    name: "orchestra_config",
    arguments: { set: { roles: { nope: "x" } } },
  });
  res = await waitReply(id);
  const bad = res.result?.content?.[0]?.text || "";
  check("bad_role_rejected", /ORCHESTRA_BAD_ROLE/.test(bad), bad.slice(0, 200));

  id = rpc("tools/call", { name: "orchestra_config", arguments: { reset: true } });
  res = await waitReply(id);
  const rst = JSON.parse(res.result?.content?.[0]?.text || "{}");
  check("reset", rst.reset === true && rst.configured === false, "");

  id = rpc("tools/call", { name: "orchestra_log", arguments: { limit: 5 } });
  res = await waitReply(id);
  const log = JSON.parse(res.result?.content?.[0]?.text || "{}");
  check("log_array", Array.isArray(log.events), "");

  // ICM init into a nested temp dir under the smoke tmp config dir.
  const icmRoot = join(process.env.HOME || "/tmp", ".llm-orchestra", "smoke-runs", String(Date.now()));
  id = rpc("tools/call", {
    name: "orchestra_icm_init",
    arguments: { task: "smoke icm", root: icmRoot },
  });
  res = await waitReply(id);
  const icm = JSON.parse(res.result?.content?.[0]?.text || "{}");
  check("icm_created", icm.created === true && icm.form === "pipeline", JSON.stringify(icm).slice(0, 200));
  check("icm_stages", (icm.stages || []).join(",") === "01_plan,02_code,03_review", "");

  id = rpc("tools/call", { name: "orchestra_icm_status", arguments: { root: icmRoot } });
  res = await waitReply(id);
  const st = JSON.parse(res.result?.content?.[0]?.text || "{}");
  check("icm_status_exists", st.exists === true && st.plan === false, JSON.stringify(st).slice(0, 200));

  // Refuse a dangerous root
  id = rpc("tools/call", {
    name: "orchestra_icm_init",
    arguments: { task: "x", root: "/", force: true },
  });
  res = await waitReply(id);
  const refused = res.result?.content?.[0]?.text || "";
  check("icm_refuses_root", /ORCHESTRA_ICM_FAIL|Refusing/.test(refused), refused.slice(0, 200));

  child.stdin.end();
} catch (e) {
  fail.push(e.message);
  console.error(e);
} finally {
  child.kill();
  try {
    rmSync(tmp, { recursive: true, force: true });
  } catch {}
}

if (fail.length) {
  console.error("SMOKE_FAILED", fail);
  process.exit(1);
}
console.log("SMOKE_OK");
