#!/usr/bin/env node
/**
 * Local API-mode test: start a throwaway OpenAI-compatible server, bind coder
 * to it via a temp config, call orchestra_ask, assert the reply came back.
 */
import { spawn } from "node:child_process";
import http from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), "orchestra-api-"));
const cfgDir = join(tmp, "cfg");
writeFileSync(
  join(tmp, "setup.json"),
  JSON.stringify({ dir: cfgDir }),
);
// Write config that the server will load via ORCHESTRA_CONFIG_DIR
import { mkdirSync } from "node:fs";
mkdirSync(cfgDir, { recursive: true });
writeFileSync(
  join(cfgDir, "config.json"),
  JSON.stringify({
    dispatch: "api",
    roles: {
      planner: { provider: "local", model: "test-planner" },
      coder: { provider: "local", model: "test-coder" },
      reviewer: { provider: "local", model: "test-reviewer" },
    },
    providers: {
      local: {
        type: "openai",
        baseURL: "http://127.0.0.1:0", // replaced after listen
        apiKey: "test-key-not-real",
      },
    },
  }),
);

const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const auth = req.headers.authorization || "";
    if (auth !== "Bearer test-key-not-real") {
      res.writeHead(401);
      res.end(JSON.stringify({ error: "bad key" }));
      return;
    }
    const parsed = JSON.parse(body || "{}");
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        model: parsed.model,
        choices: [{ message: { content: `ECHO:${parsed.model}:${parsed.messages?.[0]?.content || ""}` } }],
      }),
    );
  });
});

await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
// Patch baseURL
const cfgPath = join(cfgDir, "config.json");
const cfg = JSON.parse(await import("node:fs").then((m) => m.readFileSync(cfgPath, "utf8")));
cfg.providers.local.baseURL = `http://127.0.0.1:${port}`;
await import("node:fs").then((m) => m.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2)));

process.env.ORCHESTRA_CONFIG_DIR = cfgDir;
process.env.ORCHESTRA_PLANNER = "";
process.env.ORCHESTRA_CODER = "";
process.env.ORCHESTRA_REVIEWER = "";
process.env.ORCHESTRA_QA = "";
process.env.ORCHESTRA_DISPATCH = "";

const child = spawn(process.execPath, [join(root, "mcp/server.mjs")], {
  env: process.env,
  stdio: ["pipe", "pipe", "inherit"],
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
    const msg = JSON.parse(line);
    if (msg.id != null) replies.set(msg.id, msg);
  }
});

let nextId = 1;
function rpc(method, params) {
  const id = nextId++;
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  return id;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitReply(id) {
  const t0 = Date.now();
  while (!replies.has(id)) {
    if (Date.now() - t0 > 5000) throw new Error("timeout");
    await sleep(15);
  }
  return replies.get(id);
}

let fail = 0;
function check(name, cond, extra) {
  if (cond) console.log("PASS", name);
  else {
    console.log("FAIL", name, extra ?? "");
    fail++;
  }
}

let id = rpc("tools/call", { name: "orchestra_ask", arguments: { role: "coder", prompt: "write hello" } });
let res = await waitReply(id);
const ask = JSON.parse(res.result?.content?.[0]?.text || "{}");
check("api_dispatch", ask.dispatch === "api", JSON.stringify(ask).slice(0, 250));
check("api_text", typeof ask.text === "string" && ask.text.includes("ECHO:test-coder"), ask.text);
check("api_not_invented", !ask.action, "");

id = rpc("tools/call", { name: "orchestra_providers", arguments: { ping: "local" } });
res = await waitReply(id);
const ping = JSON.parse(res.result?.content?.[0]?.text || "{}");
check("provider_ping", ping.ok === true, JSON.stringify(ping).slice(0, 200));

id = rpc("tools/call", { name: "orchestra_config", arguments: {} });
res = await waitReply(id);
const cfgOut = JSON.parse(res.result?.content?.[0]?.text || "{}");
check("api_key_redacted", cfgOut.config?.providers?.local?.apiKey === "(redacted)", cfgOut.config?.providers?.local?.apiKey);
check("has_api_key_flag", cfgOut.config?.providers?.local?.hasApiKey === true, "");

child.kill();
server.close();
try {
  rmSync(tmp, { recursive: true, force: true });
} catch {}
if (fail) {
  console.error("API_TEST_FAILED", fail);
  process.exit(1);
}
console.log("API_TEST_OK");
